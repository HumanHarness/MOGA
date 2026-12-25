// The library (DP1.8, DP1.2): what a person judged, and what can be reused.
//   library/examples/<id>.json   one piece of feedback: a comment at a moment, or a judged example
//                                (good: an exemplar to reuse; bad: a failure to never repeat). One record for all of
//                                them: a comment can carry a verdict, a mark can carry a thread and a status.
//                                A mark keeps a snapshot of what it judged; a comment does not (it is placed by anchor).
//   library/examples/<id>.png    the frame it was judged on, when one was rendered
// An example keeps a snapshot of exactly what was judged, so it still means something after the work is changed.
// Bad examples are the visual equivalent of failing test cases: verification checks new work against them.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { noteAddress, noteAddresses } from './composition-note-addresses.ts';
import { type Example, type JudgedExample, type ListedExample, type Verdict } from '../core/library.ts';
export type { Example, Region, Scope, Verdict } from '../core/library.ts';
import type { Project } from './project.ts';
import { probeReference } from './references.ts';
import { relPath, toSlashes } from './rel.ts';
import { onExists } from './note-on.ts';
import { onFile, withFile } from './note-file.ts';
import { coded } from '../core/error-code.ts';
import { tsxNames } from './tsx-where.ts';
import { framesOf } from './note-frame-files.ts';
import { writeFileAtomic } from './write-atomic.ts';

/** The files kept with an example: its frame, clip and strip, and the clip of each fix it was given. */
const filesOf = (e: Example): string[] => [e.still, e.stillEnd, e.clip, e.strip, ...(e.attempts ?? []).map((a) => a.clip)].filter((f): f is string => !!f);

/** A mark: feedback that keeps a snapshot of what it judged (a comment has none). */
export const isMark = (e: Example) => e.snapshot !== undefined && e.snapshot !== null;
const readJSON = <T>(p: string): T => JSON.parse(fs.readFileSync(p, 'utf8'));

/**
 * A feedback record as this version keeps it. Records written before scenes were removed said `scene` (the nested
 * composition a judgement was in, or with scope scene the one judged whole): element ids are unique in a composition,
 * so the element alone names it, and a nested composition judged whole is scope layer.
 */
export function asExample(raw: (Example | (Omit<Example, 'scope'> & { scope: 'scene' })) & { scene?: string }): Example {
  const { scene, ...e } = raw;
  if (e.scope === 'scene') return { ...e, scope: 'layer', layer: scene ?? 'main' };
  // a comment said in a scene is on the clock of the nested composition the scene became
  if (scene !== undefined && e.anchor && !e.layer && e.anchor.in === undefined) return { ...e, anchor: { ...e.anchor, in: scene } };
  return e;
}
const writeJSON = (p: string, v: unknown) => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  writeFileAtomic(p, JSON.stringify(v, null, 2) + '\n');
};
// x…: made here; n… and j…: a person's comment and a model's finding, from when they lived in the composition
const ID = /^[a-z][a-z0-9]{4,24}$/;
// key order never changes a fingerprint
const stable = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(stable).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v as object)
          .sort()
          .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
          .map((k) => JSON.stringify(k) + ':' + stable((v as Record<string, unknown>)[k]))
          .join(',')}}`
      : JSON.stringify(v);
const sec = (n: number) => `${+n.toFixed(2)}s`;
/**
 * Where a judgement sits, as one path a person or an agent can type, search and sort by, like a file path:
 *   teaser · teaser/team · teaser/logo · teaser/@ctaButton · teaser@6.2s · teaser@5s-10s
 *   asset:botCard · media/ref.mov@1.5s-3s · /Users/me/clips/a.mov@2s
 * A region adds #x,y,w,h.
 */
export function addressOf(
  e: Pick<Example, 'scope' | 'composition' | 'on' | 'asset' | 'reference' | 'track' | 'layer' | 't' | 'from' | 'to' | 'region'>,
): string {
  const when =
    e.t !== undefined && e.from === undefined
      ? `@${sec(e.t)}`
      : e.from !== undefined
        ? `@${sec(e.from)}${e.to !== undefined && e.to > e.from ? `-${sec(e.to)}` : ''}`
        : '';
  const where = e.region ? `#${[e.region.x, e.region.y, e.region.w, e.region.h].map(Math.round).join(',')}` : '';
  if (e.reference) return `${e.reference}${when}${where}`;
  if (e.on) return `${e.on}${when}${where}`;
  if (e.scope === 'asset') return `asset:${e.asset}`;
  const c = e.composition ?? '';
  switch (e.scope) {
    case 'layer':
      return `${c}/${e.layer}${when}`;
    case 'track':
      return `${c}/@${e.track}`;
    case 'frame':
    case 'range':
      return `${c}${when}${where}`;
    default:
      return c;
  }
}

export const fingerprint = (v: unknown) => crypto.createHash('sha256').update(stable(v)).digest('hex').slice(0, 16);

/** What a person says of a part of the work, before the rest of the example is filled in. */
export type Judgement = Omit<JudgedExample, 'id' | 'createdAt' | 'snapshot' | 'hash' | 'author'> & { author?: string };

export class Library {
  private project: Project;
  constructor(project: Project) {
    this.project = project;
  }
  private dir(kind: 'examples') {
    return path.join(this.project.dir, 'library', kind);
  }
  private exampleFile(id: string) {
    if (!ID.test(id)) throw new Error(`invalid example id "${id}"`);
    return path.join(this.dir('examples'), id + '.json');
  }
  examples(
    f: {
      verdict?: Verdict;
      composition?: string;
      /** Feedback on this library item (kind:name). */
      on?: string;
      asset?: string;
      reference?: string;
      open?: boolean;
      /** Comments too, not only marks. */
      all?: boolean;
    } = {},
  ): ListedExample[] {
    const d = this.dir('examples');
    if (!fs.existsSync(d)) return [];
    const addresses = noteAddresses(this.project.dir);
    return fs
      .readdirSync(d)
      .filter((n) => n.endsWith('.json'))
      .map((n) => onFile(this.project.dir, noteAddress(asExample(readJSON(path.join(d, n))), addresses)))
      .filter(
        (e) =>
          (f.all || isMark(e)) &&
          (!f.verdict || e.verdict === f.verdict) &&
          (!f.composition || e.composition === f.composition) &&
          (!f.on || e.on === f.on) &&
          (!f.asset || e.asset === f.asset) &&
          (!f.reference || e.reference === f.reference) &&
          (!f.open || (e.verdict === 'bad' ? !e.guard : !e.promoted)),
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((e) => ({ ...e, address: addressOf(e), ...(this.gone(e) ? { gone: true } : {}) }));
  }
  example(id: string): Example {
    const f = this.exampleFile(id);
    if (!fs.existsSync(f)) throw new Error(`example ${id} not found`);
    return onFile(this.project.dir, noteAddress(asExample(readJSON(f)), noteAddresses(this.project.dir)));
  }
  save(e: Example): Example {
    writeJSON(this.exampleFile(e.id), withFile(this.project.dir, noteAddress(e, noteAddresses(this.project.dir), true)));
    return e;
  }
  /** The thing an example was judged on no longer exists (deleted, or a linked video moved): its clip and snapshot remain. */
  gone(e: Example): boolean {
    if (e.reference) return !fs.existsSync(path.resolve(this.project.dir, e.reference));
    if (e.on) return !onExists(this.project, e.on);
    if (e.composition) return !tsxNames(this.project).includes(e.composition);
    // an asset, which only a project in JSON had
    return !!e.asset;
  }
  /** Deletes an example and everything kept with it: its frame, clip and strip. */
  remove(id: string) {
    const e = this.example(id);
    fs.rmSync(this.exampleFile(id));
    for (const f of filesOf(e)) if (f) fs.rmSync(path.join(this.project.dir, f), { force: true });
    // a note's frames go by their names, also when this copy of it does not name them yet (ops/note-frame-files.ts)
    for (const p of framesOf(this.dir('examples'), id)) fs.rmSync(p, { force: true });
  }
  /** A note's frame as it was written (suffix -end: a stretch's last), a WebP (ops/registry/note-frames.ts). */
  framePath(id: string, suffix = '') {
    return framesOf(this.dir('examples'), id)[suffix ? 1 : 0];
  }
  /** An example's judged frame. */
  stillPath(id: string) {
    return path.join(this.dir('examples'), id + '.png');
  }
  clipPath(id: string) {
    return path.join(this.dir('examples'), id + '.mp4');
  }
  /** The clip of a fix: the kept change as it looked, next to the feedback it answered. */
  fixClipPath(id: string, n: number) {
    return path.join(this.dir('examples'), `${id}-fix${n}.mp4`);
  }
  stripPath(id: string) {
    return path.join(this.dir('examples'), id + '-strip.png');
  }
  /** Files under library/examples/ that no example points at (left by a crash or an older version), relative to the project. */
  orphans(): string[] {
    const d = this.dir('examples');
    if (!fs.existsSync(d)) return [];
    const kept = new Set(this.examples().flatMap(filesOf).map(toSlashes));
    return fs
      .readdirSync(d)
      .filter((f) => !f.endsWith('.json'))
      .map((f) => relPath(this.project.dir, path.join(d, f)))
      .filter((f) => !kept.has(f));
  }

  /** Make an example from a judgement: resolves the target, snapshots it and fingerprints the element. judgeTsx: what is
   * kept of a composition (ops/registry/tsx-judge.ts), undefined when there is none of that name. */
  make(input: Judgement, judgeTsx: (i: Judgement) => (Partial<JudgedExample> & { snapshot: unknown }) | undefined): JudgedExample {
    // scope scene and a scene field are the old way to name a nested composition
    const i = asExample(input as Example) as typeof input;
    const id = 'x' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
    const mentions = [...new Set([...(i.mentions ?? []), ...[...i.note.matchAll(/@([\p{L}\p{N}_.-]+)/gu)].map((m) => m[1])])];
    const base = {
      ...i,
      ...(mentions.length ? { mentions } : {}),
      id,
      author: i.author ?? 'human',
      createdAt: new Date().toISOString(),
    };
    if (i.scope === 'reference') {
      if (!i.reference) throw new Error('scope reference needs reference (a video path in the project, e.g. media/ref.mov)');
      const r = probeReference(this.project.dir, i.reference);
      const from = i.from ?? i.t,
        to = i.to ?? i.from ?? i.t;
      if (from !== undefined && (from < 0 || from > r.duration + 1e-3)) throw new Error(`from ${from} is outside ${r.path} (0–${r.duration} s)`);
      if (from !== undefined && to !== undefined && to < from) throw new Error('to must not be before from');
      const g = i.region;
      if (g && (g.x < 0 || g.y < 0 || g.x + g.w > r.width + 0.5 || g.y + g.h > r.height + 0.5))
        throw new Error(`region is outside the ${r.width}×${r.height} frame of ${r.path}`);
      return { ...base, reference: r.path, snapshot: r, hash: fingerprint({ path: r.path, bytes: r.bytes, duration: r.duration }) };
    }
    if (!i.composition) throw new Error(`scope ${i.scope} needs composition`);
    const judged = judgeTsx(i);
    if (!judged) throw coded('composition/missing', { name: i.composition }, `no composition "${i.composition}"`);
    return { ...base, ...judged };
  }
}
