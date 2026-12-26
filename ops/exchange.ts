// Moving work between projects (FR1): the bundle a composition or a taste travels in, and the other projects of this
// computer. How a composition is copied is in ops/tsx-exchange.ts.
//   bundle  <dir>/<name>.moga/  moga-bundle.json { kind, name, from }, then a small project: moga.json, compositions/,
//           the components, packages and pages the composition uses, media/, locales/<lang>.json (the translations of
//           its words) and tokens.json (the project tokens it names); or a TASTE.md with its rules and style
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import { idOf, listProjects } from './projects.ts';
import { Project as ProjectClass } from './project.ts';
import { head } from './history.ts';
import { type Project } from './project.ts';
import { mergeTaste, readTaste, type TasteMerge } from './taste.ts';
import { mediaPath } from '../core/media-names.ts';
import type { Origin } from '../core/types.ts';

export type ImportResult = {
  name: string;
  from: Origin;
  /** The components, packages and pages it uses that were copied in, by path. */
  components: string[];
  media: string[];
  /** Translations added here, per language (one already here is kept). */
  strings: Record<string, number>;
  /** Project tokens added to this project's own tokens. */
  tokens: string[];
  /** What came over but may not read the same here. */
  warnings: string[];
};

/** How a composition is copied (ops/tsx-exchange.ts, which reads TSX), for a Hub package (ops/bundle-compositions.ts):
 * given here by the operation registry, so what is below the TSX reader can ask for it. */
export type TsxExchange = {
  is: (dir: string, name: string) => boolean;
  copyInto: (src: Project, dst: Project, name: string, o: { as?: string; from?: Origin }) => ImportResult;
  /** One composition on its own, as a package carries it: its files by path, the media it names, the compositions it
   * places, and the title and description it gives itself. */
  own: (p: Project, name: string) => { files: Record<string, Uint8Array>; media: string[]; nested: string[]; said: { title?: string; description?: string } };
};
let tsx: TsxExchange | null = null;
export const useTsxExchange = (x: TsxExchange) => {
  tsx = x;
};
export const tsxExchange = (): TsxExchange => {
  if (!tsx) throw new Error('compositions cannot be copied before the operation registry is loaded');
  return tsx;
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Paths under media/ that any string in a document points at (`/media/x.webp` as layers write it, or `media/x.webp`). */
export function mediaIn(v: unknown, out = new Set<string>()): Set<string> {
  if (typeof v === 'string') {
    const m = mediaPath(v);
    if (m) out.add(m);
  } else if (Array.isArray(v)) v.forEach((x) => mediaIn(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => mediaIn(x, out));
  return out;
}

/**
 * Writes the project's taste to <dir>/<name>.moga/: its TASTE.md (look, motion presets and limits, the rules learned
 * from feedback with the cases they came from, its prose) and the style package it extends when that is the
 * project's own (styles/<name>/).
 */
export function exportTaste(p: Project, dir: string, name = 'taste'): { bundle: string; presets: string[]; rules: string[]; docs: string[]; style?: string } {
  const src = path.join(p.dir, 'TASTE.md');
  if (!fs.existsSync(src)) throw new Error('this project has no TASTE.md yet: there is no taste to export');
  const out = path.resolve(dir, `${name}.moga`);
  if (fs.existsSync(out)) throw new Error(`${out} exists already`);
  fs.mkdirSync(out, { recursive: true });
  fs.copyFileSync(src, path.join(out, 'TASTE.md'));
  const t = readTaste(p.dir);
  if (!t.style.builtin) fs.cpSync(path.join(p.dir, t.style.dir), path.join(out, 'styles', t.style.name), { recursive: true });
  const docs = ruleDocs(p.dir);
  for (const f of docs) {
    fs.mkdirSync(path.join(out, 'rules'), { recursive: true });
    fs.copyFileSync(path.join(p.dir, 'rules', f), path.join(out, 'rules', f));
  }
  const from: Origin = { project: idOf(p.dir), projectName: p.name, name, version: head(p)?.id };
  fs.writeFileSync(path.join(out, 'moga.json'), JSON.stringify({ name: p.name, lang: p.sourceLang }, null, 2) + '\n');
  fs.writeFileSync(path.join(out, 'moga-bundle.json'), JSON.stringify({ kind: 'taste', name, from }, null, 2) + '\n');
  // what it adds over MOGA's default style (a folder with no TASTE.md reads as that style)
  const base = readTaste(path.join(out, 'styles'));
  return {
    bundle: out,
    presets: Object.keys(t.motion).filter((n) => !same(t.motion[n], base.motion[n])),
    rules: t.rules.filter((r) => !base.rules.some((b) => same(b, r))).map((r) => r.id),
    docs,
    ...(t.style.builtin ? {} : { style: t.style.name }),
  };
}

/** The project's other settled rule files, rules/<name>.md, written by people beside TASTE.md. */
function ruleDocs(dir: string): string[] {
  const d = path.join(dir, 'rules');
  return fs.existsSync(d)
    ? fs
        .readdirSync(d)
        .filter((f) => f.endsWith('.md') && fs.statSync(path.join(d, f)).isFile())
        .sort()
    : [];
}

/** Brings a taste (a project's folder or a taste bundle) into `dst`: see mergeTaste. Its own style package comes too. */
export function importTaste(src: string, dst: Project, origin: string): TasteMerge & { from: string; docs: string[]; style?: string } {
  const f = path.join(src, 'TASTE.md');
  if (!fs.existsSync(f)) throw new Error(`"${origin}" has no TASTE.md: there is no taste to import`);
  // rule files: one missing here is added; one of the same name here is kept as it is
  const docs: string[] = [];
  const kept: string[] = [];
  for (const d of ruleDocs(src)) {
    const to = path.join(dst.dir, 'rules', d);
    if (fs.existsSync(to)) {
      if (fs.readFileSync(to, 'utf8') !== fs.readFileSync(path.join(src, 'rules', d), 'utf8')) kept.push(d);
      continue;
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(src, 'rules', d), to);
    docs.push(d);
  }
  if (path.resolve(src) === path.resolve(dst.dir)) throw new Error("that is this project's own taste");
  const t = readTaste(src);
  let style: string | undefined;
  if (!t.style.builtin && !fs.existsSync(path.join(dst.dir, 'styles', t.style.name))) {
    fs.cpSync(path.join(src, t.style.dir), path.join(dst.dir, 'styles', t.style.name), { recursive: true });
    style = t.style.name;
  }
  const r = mergeTaste(dst.dir, fs.readFileSync(f, 'utf8'), origin);
  for (const d of kept) r.warnings.push(`rules/${d}：这里已有，和「${origin}」的不同，保留了这里的`);
  return { ...r, from: origin, docs, ...(style ? { style } : {}) };
}

/** What a bundle holds: its kind, name and origin. */
export function readBundle(dir: string): { kind: 'compositions' | 'assets' | 'taste'; name: string; from: Origin } {
  const f = path.join(dir, 'moga-bundle.json');
  if (!fs.existsSync(f)) throw new Error(`${dir} is not a MOGA bundle (no moga-bundle.json; export_item makes one)`);
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

/** A bundle folder as one .zip file, the folder itself at its top (<name>.moga/…), for where a folder can't go: a
 * browser's download, an email. import_item reads it back (unzipBundle). */
export function zipBundle(dir: string): Uint8Array {
  const top = path.basename(dir);
  const files: Record<string, Uint8Array> = {};
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.isFile()) files[[top, ...path.relative(dir, f).split(path.sep)].join('/')] = new Uint8Array(fs.readFileSync(f));
    }
  };
  walk(dir);
  return zipSync(files, { level: 6, mtime: new Date(1980, 0, 2) });
}

/** A zipped bundle (zipBundle) unpacked into a new folder `root` under the system's temp folder; `dir` is the bundle
 * in it, for readBundle and copyInto. The caller removes `root` when done. */
export function unzipBundle(file: string): { root: string; dir: string } {
  const files = unzipSync(new Uint8Array(fs.readFileSync(file)));
  for (const rel of Object.keys(files))
    if (rel.startsWith('/') || rel.split('/').includes('..')) throw new Error(`${file} is not a MOGA bundle: it writes outside its folder (${rel})`);
  fs.mkdirSync(os.tmpdir(), { recursive: true });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bundle-'));
  for (const [rel, data] of Object.entries(files)) {
    if (rel.endsWith('/')) continue;
    const f = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, data);
  }
  // the bundle is the folder at the top that holds moga-bundle.json (or the zip's root, zipped without one)
  const top = fs.readdirSync(root).find((d) => fs.existsSync(path.join(root, d, 'moga-bundle.json')));
  return { root, dir: top ? path.join(root, top) : root };
}

/** The other projects this computer remembers (whose folders are still there). */
export function otherProjects(p: Project): Project[] {
  const here = path.resolve(p.dir);
  return listProjects()
    .filter((e) => !e.missing && path.resolve(e.dir) !== here)
    .map((e) => new ProjectClass(e.dir));
}
