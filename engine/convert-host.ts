// The converter's host on this computer (engine/convert-core.ts ConvertHost): the project's and MOGA's own files, a
// project component's page module, the component host page's script bundled with esbuild, and a module imported by
// its file. engine/convert.ts (the command line) and convert_project (ops/registry/convert-project.ts) both use it.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { contentHash, sha } from '../ops/package-format.ts';
import { checkSource, componentFiles, moduleCode } from '../ops/components.ts';
import { folderFiles } from '../ops/packages.ts';
import type { ConvertHost } from './convert-core.ts';

/** runtime/component-host.ts bundled for a page, once a process. */
let hostJs: string | undefined;

/** In the tab the trusted host is bundled at build time. Component code stays in its own page. */
let references: Record<string, string> = {};
/** A module the converter imports from a project's components (the official transitions' and the icon button's own
 * code, engine/convert-core.ts), where it cannot be imported by its file: the tab has no file URLs. Answers the build
 * of MOGA's own copy when the project's file is that copy, else null. */
export type BundledModule = (file: string, text: string) => Promise<unknown> | null;
let bundled: BundledModule | undefined;
export function useComponentHost(source: string, examples: Record<string, string>, modules?: BundledModule) {
  hostJs = source;
  references = examples;
  bundled = modules;
}

export function exampleHash(files: Record<string, Uint8Array>) {
  return contentHash(Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha(bytes)])));
}

/** The hash of each of MOGA's example components (`<pack>/<tag>`), which the tab is built with: there the converter
 * knows a project's copy as MOGA's own by its hash (`matchesExample`), as this computer knows it by comparing it with
 * the example (engine/convert-core.ts isOfficial). Every example's components: the ones drawn from engine/library, and
 * the ones translated to native elements (the sample's m3e-*, the components pack's expressive-shape, the motion
 * pack's subtitle-track). `read` hears each file read. */
export function exampleHashes(repo: string, read?: (file: string) => void): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pack of fs.readdirSync(path.join(repo, 'examples'))) {
    const folder = path.join(repo, 'examples', pack, 'components');
    if (!fs.existsSync(folder)) continue;
    for (const tag of fs.readdirSync(folder)) {
      const original = path.join(folder, tag);
      if (!fs.statSync(original).isDirectory()) continue;
      const files = folderFiles(original);
      if (read) for (const f of Object.keys(files)) read(path.join(original, f));
      out[pack + '/' + tag] = exampleHash(files);
    }
  }
  return out;
}

export function nodeHost(dir: string, repo: string, examples = references): ConvertHost {
  return {
    read(file) {
      const st = fs.statSync(file, { throwIfNoEntry: false });
      return st?.isFile() ? new Uint8Array(fs.readFileSync(file)) : null;
    },
    list(folder) {
      const st = fs.statSync(folder, { throwIfNoEntry: false });
      return st?.isDirectory() ? fs.readdirSync(folder, { withFileTypes: true }).map((e) => ({ name: e.name, dir: e.isDirectory() })) : null;
    },
    matchesExample: (pack, tag, files) => examples[pack + '/' + tag] === exampleHash(files),
    moduleCode(tag) {
      const project = path.resolve(dir);
      const { name, source } = componentFiles(project, tag);
      // Plain JavaScript is copied as-is. Validate it before committing a converted page.
      if (name === 'component.js' && source) checkSource(tag, name, fs.readFileSync(source, 'utf8'));
      return moduleCode(project, tag);
    },
    hostJs() {
      if (hostJs) return hostJs;
      const es = createRequire(import.meta.url)('esbuild') as typeof import('esbuild');
      const r = es.buildSync({ entryPoints: [path.join(repo, 'runtime/component-host.ts')], bundle: true, format: 'esm', platform: 'browser', write: false });
      return (hostJs = r.outputFiles[0]!.text);
    },
    importModule: (file) => {
      if (!bundled) return import(pathToFileURL(file).href);
      // a module MOGA did not build is not run in the tab: its project changed it, and the converter says so
      return (
        bundled(file, fs.readFileSync(file, 'utf8')) ??
        Promise.reject(new Error(`${path.basename(path.dirname(file))}/${path.basename(file)} is not MOGA's own, so it cannot be converted in the browser`))
      );
    },
  };
}
