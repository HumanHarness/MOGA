// The files of one version for the engine preview. Nothing is restored to the project. Source
// packages are kept by hash in moga.json, so only the exact bytes that match that hash can stand in.
import fs from 'node:fs';
import path from 'node:path';
import * as history from './history.ts';
import { folderFiles } from './packages.ts';
import { contentHash, sha } from './package-format.ts';
import { sourceDir } from './source-packages.ts';
import type { Project } from './project.ts';

export function versionSource(p: Project, version: string) {
  if (!version || history.get(p, version).id !== version) throw new Error('version not found: ' + version);
  const config = history.show(p, version, 'moga.json') as { packages?: Record<string, { hash: string }> };
  const packages = new Map<string, Record<string, Uint8Array>>();
  return (rel: string): string => {
    if (rel === 'moga.json') return JSON.stringify(config);
    const pack = /^packages\/(@[^/]+\/[^/]+)\/(.+)$/.exec(rel);
    if (pack) {
      const name = pack[1]!;
      const hash = config.packages?.[name]?.hash;
      if (!hash) throw new Error('package not found: ' + name);
      let files = packages.get(name);
      if (!files) {
        files = folderFiles(sourceDir(p.dir, name));
        if (contentHash(Object.fromEntries(Object.entries(files).map(([key, b]) => [key, sha(b)]))) !== hash)
          throw new Error('package version not found: ' + name);
        packages.set(name, files);
      }
      const data = files[pack[2]!];
      if (data instanceof Uint8Array) return new TextDecoder().decode(data);
    } else if (history.get(p, version).tree[rel]) {
      const body = history.show(p, version, rel);
      if (typeof body === 'string') return body;
    }
    throw new Error('version file not found: ' + rel);
  };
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
