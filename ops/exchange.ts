// Moving work between projects (FR1): a composition or an asset copied from another project, or from a bundle on disk,
// with the assets its layers use and the media files it points at. A copy is the project's own from then on: changing
// it never touches the original, and the original changing never moves it. It remembers where it came from
// ({ project, name, version }), so a library can say what was taken from where, and what of its own others use.
//   bundle  <dir>/<name>.moga/  moga-bundle.json { kind, name, from }, compositions/ or assets/, assets/, media/
// An asset of the same name that is already here and the same is shared; one that differs is copied under a new
// name (<name>-2, …) and the copied layers point at it, so nothing of this project changes by importing.
import fs from 'node:fs';
import path from 'node:path';
import { idOf, listProjects } from './projects.ts';
import { Project as ProjectClass } from './project.ts';
import { head } from './history.ts';
import type { Project } from './project.ts';
import type { Asset, Doc, Origin } from '../core/types.ts';

export type Kind = 'compositions' | 'assets';
export type ImportResult = {
  kind: Kind;
  name: string;
  from: Origin;
  /** Assets copied in (renamed: [from, to]), and the ones that were here already and the same. */
  assets: { copied: string[]; renamed: [string, string][]; shared: string[] };
  media: string[];
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const strip = <T extends { from?: Origin }>(x: T) => {
  const { from: _f, ...rest } = x;
  return rest;
};

/** The assets a composition's layers use. */
export function assetsUsed(doc: Doc): string[] {
  const out = new Set<string>();
  for (const s of doc.scenes ?? []) for (const l of s.layers ?? []) if (l.use) out.add(l.use);
  return [...out];
}
/** Paths under media/ that any string in a document points at. */
export function mediaIn(v: unknown, out = new Set<string>()): Set<string> {
  if (typeof v === 'string') {
    if (v.startsWith('media/')) out.add(v);
  } else if (Array.isArray(v)) v.forEach((x) => mediaIn(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => mediaIn(x, out));
  return out;
}

/** A name not taken in `kind`: `name`, else name-2, name-3, … */
function free(p: Project, kind: Kind, name: string): string {
  const taken = new Set(p.list(kind));
  if (!taken.has(name)) return name;
  for (let k = 2; ; k++) if (!taken.has(`${name}-${k}`)) return `${name}-${k}`;
}

/** Copies one composition or asset from `src` (a project, or an unpacked bundle laid out like one) into `dst`. */
export function copyInto(src: Project, dst: Project, kind: Kind, name: string, o: { as?: string; from?: Origin } = {}): ImportResult {
  if (path.resolve(src.dir) === path.resolve(dst.dir)) throw new Error(`"${name}" is in this project already`);
  const from: Origin = o.from ?? { project: idOf(src.dir), projectName: src.name, name, version: head(src)?.id };
  const result: ImportResult = { kind, name: '', from, assets: { copied: [], renamed: [], shared: [] }, media: [] };
  // the assets first, so the composition can point at whatever name each one ends up with
  const rename = new Map<string, string>();
  const wanted = kind === 'compositions' ? assetsUsed(src.get('compositions', name)) : [];
  for (const a of wanted) {
    if (!src.list('assets').includes(a)) continue;
    const theirs = src.get('assets', a);
    if (dst.list('assets').includes(a) && same(strip(dst.get('assets', a)), strip(theirs))) {
      result.assets.shared.push(a);
      continue;
    }
    const to = free(dst, 'assets', a);
    dst.put('assets', to, { ...theirs, from: { ...from, name: a } } satisfies Asset);
    if (to === a) result.assets.copied.push(a);
    else {
      result.assets.renamed.push([a, to]);
      rename.set(a, to);
    }
  }
  const target = free(dst, kind, o.as || name);
  if (kind === 'compositions') {
    const doc = structuredClone(src.get('compositions', name));
    for (const s of doc.scenes ?? []) for (const l of s.layers ?? []) if (l.use && rename.has(l.use)) l.use = rename.get(l.use);
    // notes are a conversation about the original, not about this copy
    delete doc.notes;
    doc.meta = { ...doc.meta, from };
    dst.put('compositions', target, doc);
    mediaIn(doc).forEach((m) => result.media.push(m));
  } else {
    const a = src.get('assets', name);
    dst.put('assets', target, { ...a, from });
    mediaIn(a).forEach((m) => result.media.push(m));
  }
  // media: copied when it is not here; one of the same path that differs is a conflict the person settles
  for (const m of result.media) {
    const a = path.join(src.dir, m),
      b = path.join(dst.dir, m);
    if (!fs.existsSync(a)) continue;
    if (fs.existsSync(b) && fs.statSync(a).size !== fs.statSync(b).size)
      throw new Error(`${m} is here already and differs from the one in "${from.projectName ?? from.project}"`);
    if (!fs.existsSync(b)) {
      fs.mkdirSync(path.dirname(b), { recursive: true });
      fs.copyFileSync(a, b);
    }
  }
  result.name = target;
  return result;
}

/** Writes a composition or an asset with everything it needs to <dir>/<name>.moga/, for another project to import. */
export function exportBundle(p: Project, kind: Kind, name: string, dir: string): { bundle: string; files: number } {
  const out = path.resolve(dir, `${name}.moga`);
  if (fs.existsSync(out)) throw new Error(`${out} exists already`);
  const doc = p.get(kind as 'compositions', name) as Doc | Asset;
  const from: Origin = { project: idOf(p.dir), projectName: p.name, name, version: head(p)?.id };
  const files: [string, string][] = [[p.file(kind, name), path.join(out, kind, `${name}.json`)]];
  if (kind === 'compositions')
    for (const a of assetsUsed(doc as Doc)) if (p.list('assets').includes(a)) files.push([p.file('assets', a), path.join(out, 'assets', `${a}.json`)]);
  const media = new Set<string>();
  for (const [f] of files) mediaIn(JSON.parse(fs.readFileSync(f, 'utf8')), media);
  for (const m of media) if (fs.existsSync(path.join(p.dir, m))) files.push([path.join(p.dir, m), path.join(out, m)]);
  for (const [a, b] of files) {
    fs.mkdirSync(path.dirname(b), { recursive: true });
    fs.copyFileSync(a, b);
  }
  // a bundle reads as a small project, so importing one is copying from a project
  fs.writeFileSync(path.join(out, 'moga.json'), JSON.stringify({ name: p.name }, null, 2) + '\n');
  fs.writeFileSync(path.join(out, 'moga-bundle.json'), JSON.stringify({ kind, name, from }, null, 2) + '\n');
  return { bundle: out, files: files.length };
}

/** What a bundle holds: its kind, name and origin. */
export function readBundle(dir: string): { kind: Kind; name: string; from: Origin } {
  const f = path.join(dir, 'moga-bundle.json');
  if (!fs.existsSync(f)) throw new Error(`${dir} is not a MOGA bundle (no moga-bundle.json; export_bundle makes one)`);
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

/** The other projects this computer remembers (whose folders are still there). */
export function otherProjects(p: Project): Project[] {
  const here = path.resolve(p.dir);
  return listProjects()
    .filter((e) => !e.missing && path.resolve(e.dir) !== here)
    .map((e) => new ProjectClass(e.dir));
}

type Shared = { kind: 'composition' | 'asset'; name: string; usedBy: { project: string; projectName: string; as: string }[] };
/** This project's compositions and assets that other projects copied, and which projects. */
export function usedElsewhere(p: Project, others = otherProjects(p)): Shared[] {
  const id = idOf(p.dir);
  const out = new Map<string, Shared>();
  for (const o of others)
    for (const kind of ['compositions', 'assets'] as const)
      for (const n of o.list(kind)) {
        let from: Origin | undefined;
        try {
          const x = o.get(kind as 'compositions', n) as Doc & Asset;
          from = kind === 'compositions' ? x.meta?.from : x.from;
        } catch {
          continue;
        }
        if (from?.project !== id) continue;
        const k = `${kind}:${from.name}`;
        const s = out.get(k) ?? { kind: kind === 'compositions' ? 'composition' : 'asset', name: from.name, usedBy: [] };
        s.usedBy.push({ project: idOf(o.dir), projectName: o.name, as: n });
        out.set(k, s);
      }
  return [...out.values()];
}

/**
 * Writes this project's copy back over its original, in the project it came from: the "change the original too" a
 * person chooses. The original project records it as a version of its own (so it can be taken back there), and this
 * copy now follows that version. Assets the copy's layers use are pointed back at the original's names; the assets
 * themselves are not written back.
 */
export function pushBack(here: Project, origin: Project, kind: Kind, name: string): { project: string; name: string } {
  const mine = here.get(kind as 'compositions', name) as Doc & Asset;
  const from = kind === 'compositions' ? mine.meta?.from : mine.from;
  if (!from) throw new Error(`"${name}" was not copied from another project: there is no original to change`);
  const copy = structuredClone(mine);
  if (kind === 'compositions') {
    // an asset copied under a new name (title-2) is the original's title there
    const back = new Map<string, string>();
    for (const a of here.list('assets')) {
      const f = here.get('assets', a).from;
      if (f?.project === from.project && f.name !== a) back.set(a, f.name);
    }
    for (const s of copy.scenes ?? []) for (const l of s.layers ?? []) if (l.use && back.has(l.use)) l.use = back.get(l.use);
    const theirs = origin.list('compositions').includes(from.name) ? origin.get('compositions', from.name) : null;
    // the original keeps its own conversation (notes) and has no origin of its own
    const { from: _f, ...meta } = copy.meta ?? {};
    copy.meta = meta;
    if (theirs?.notes) copy.notes = theirs.notes;
    else delete copy.notes;
    if (!copy.meta || !Object.keys(copy.meta).length) delete copy.meta;
  } else delete copy.from;
  origin.put(kind, from.name, copy);
  return { project: from.project, name: from.name };
}
