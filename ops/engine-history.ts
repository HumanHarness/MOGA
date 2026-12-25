// The files of one version for the engine preview, in today's format (ops/version-files.ts). Nothing is restored to the
// project. History keeps a source package's record and not its files, so only the copy here of that same package,
// unchanged, can stand in: it is in the format the project is in.
import fs from 'node:fs';
import path from 'node:path';
import { FORMAT } from '../core/format-version.ts';
import { sourceFiles } from './engine-preview.ts';
import * as history from './history.ts';
import { folderFiles, type PackageRecord } from './packages.ts';
import { copyHash, heldNow, sourceDir, sourceHash, sourceRecords, upgradedFiles } from './source-packages.ts';
import type { Project } from './project.ts';
import { versionFile } from './version-files.ts';

type Config = { packages?: Record<string, PackageRecord> };

export function versionSource(p: Project, version: string) {
  if (!version || history.get(p, version).id !== version) throw new Error('version not found: ' + version);
  const config = versionFile(p, version, 'moga.json') as Config;
  const records = heldNow(config.packages ?? {}, sourceRecords(p));
  const packages = new Map<string, Record<string, Uint8Array>>();
  return (rel: string): string => {
    if (rel === 'moga.json') return JSON.stringify(config);
    const pack = /^packages\/(@[^/]+\/[^/]+)\/(.+)$/.exec(rel);
    if (pack) {
      const name = pack[1]!;
      const record = records[name];
      if (!record?.hash) throw new Error('package not found: ' + name);
      let files = packages.get(name);
      if (!files) {
        if (sourceHash(p.dir, name) !== copyHash(record)) throw new Error('package version not found: ' + name);
        files = upgradedFiles(folderFiles(sourceDir(p.dir, name)), (p.config as { format?: unknown }).format);
        packages.set(name, files);
      }
      const data = files[pack[2]!];
      if (data instanceof Uint8Array) return new TextDecoder().decode(data);
    } else {
      const body = versionFile(p, version, rel);
      if (typeof body === 'string') return body;
    }
    throw new Error('version file not found: ' + rel);
  };
}

/** The files of a TSX composition as they were in a version, written under `into` as a project of their own (its
 * translations into `lang` too), for the engine to draw with the media the project has now. */
export function versionFolder(p: Project, version: string, entry: string, into: string, lang?: string): string {
  const read = versionSource(p, version);
  const { files } = sourceFiles(path.join(p.dir, entry), { root: p.dir, read });
  const { packages } = JSON.parse(read('moga.json')) as Config;
  const out: Record<string, string> = Object.fromEntries(Object.entries(files).map(([f, text]) => [path.relative(p.dir, f).split(path.sep).join('/'), text]));
  // no more of its settings than names what it imports
  out['moga.json'] = JSON.stringify({ format: FORMAT, ...(packages ? { packages } : {}) });
  const words = `locales/${lang}.json`;
  const said = lang && versionFile(p, version, words);
  if (said) out[words] = JSON.stringify(said);
  fs.rmSync(into, { recursive: true, force: true });
  for (const [rel, text] of Object.entries(out)) {
    const file = path.join(into, ...rel.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  return into;
}

/** A version's tracked files written out as a project of its own (out/engine/versions/<id>/), with the project's other
 * files (media, fonts, packages) linked in from where they are: what the converter reads to draw a composition that
 * was still JSON at that version (ops/engine-render.ts engineSource). Written once: a version never changes. */
export function versionProject(p: Project, version: string): string {
  const commit = history.get(p, version);
  if (!version || commit.id !== version) throw new Error('version not found: ' + version);
  const dir = path.join(p.dir, 'out', 'engine', 'versions', version);
  const done = path.join(dir, '.written');
  if (fs.existsSync(done)) return dir;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const files = Object.keys(commit.tree);
  for (const rel of files) {
    const body = history.show(p, version, rel);
    const to = path.join(dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, typeof body === 'string' ? body : JSON.stringify(body, null, 2) + '\n');
  }
  // what history does not keep, linked: a folder history keeps files of has its other entries linked one by one
  const kept = new Set(files);
  const link = (rel: string) => {
    const from = path.join(p.dir, rel);
    const to = path.join(dir, rel);
    if (kept.has(rel.split(path.sep).join('/')) || fs.existsSync(to)) return;
    // a junction needs no rights on Windows; a file is copied there rather than linked
    if (fs.statSync(from).isDirectory()) fs.symlinkSync(from, to, 'junction');
    else fs.copyFileSync(from, to);
  };
  for (const e of fs.readdirSync(p.dir)) {
    if (e === 'out' || e.startsWith('.')) continue;
    if (files.some((f) => f.startsWith(e + '/'))) {
      for (const c of fs.readdirSync(path.join(p.dir, e)))
        if (!fs.statSync(path.join(p.dir, e, c)).isDirectory() || !files.some((f) => f.startsWith(`${e}/${c}/`))) link(path.join(e, c));
    } else link(e);
  }
  fs.writeFileSync(done, '');
  return dir;
}
