// The converter's host on this computer (engine/convert-core.ts ConvertHost): the project's and MOGA's own files, a
// project component's page module, the component host page's script bundled with esbuild, and a module imported by
// its file. engine/convert.ts (the command line) and convert_project (ops/registry/convert-project.ts) both use it.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { contentHash, sha } from '../ops/package-format.ts';
import { checkSource, componentFiles, moduleCode } from '../ops/components.ts';
import type { ConvertHost } from './convert-core.ts';

/** runtime/component-host.ts bundled for a page, once a process. */
let hostJs: string | undefined;

/** In the tab the trusted host is bundled at build time. Component code stays in its own page. */
let references: Record<string, string> = {};
export function useComponentHost(source: string, examples: Record<string, string>) {
  hostJs = source;
  references = examples;
}

export function exampleHash(files: Record<string, Uint8Array>) {
  return contentHash(Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha(bytes)])));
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
    importModule: (file) => import(pathToFileURL(file).href),
  };
}
