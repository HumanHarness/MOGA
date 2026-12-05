// Reviewing a change element by element (FR1.9): one agent turn (or any stretch of the history) can touch many
// elements at once. Its field changes are grouped by the element they belong to (a layer, a scene, a composition's
// own settings, an asset, a file), and a person keeps or takes back each one on its own, as a code review keeps or
// takes back each hunk. Taking one back writes the values it had before into the files as they are now, so the
// other elements keep what the agent did; it is a commit of its own and can be undone. What a person decided is
// kept in history/reviews.jsonl, last word wins. Any version can be shown on the stage, so before and after are seen
// as pictures, not only as values.
import fs from 'node:fs';
import path from 'node:path';
import type { Asset, Attempt, Doc, Tuned } from '../core/types.ts';
import * as history from './history.ts';
import type { FieldChange } from './history.ts';
import { keepOf, valueAt } from './trail.ts';
import { statusOf } from './feedback.ts';
import { Library, type Example } from './library.ts';
import { MG, type Project } from './project.ts';
import { playsOf, wholeOf, type Play } from './plays.ts';

/** A version: a commit id, or "now" (the files as they are). */
export type Version = string;
/** Where an element is on a version's timeline: shown from start to end, coming in at enter, landed at at; clear is when
 * the composition it is in has finished its transition in (before it, the frame is still the one going out). */
export type Place = { start: number; end: number; enter: number; at: number; clear?: number };
export type Unit = {
  /** Stable within a from..to range: c:<composition>/[<nested composition>/]<element>, c:<composition>, a:<asset>, f:<file>. */
  id: string;
  file: string;
  /** layer: an element (or a composition nested inline, which is one too). */
  kind: 'layer' | 'composition' | 'asset' | 'file';
  composition?: string;
  asset?: string;
  /** The nested composition the element is in (none: the composition itself). */
  scene?: string;
  /** The element's id. */
  layer?: string;
  /** Where the element is in the document (a JSON Pointer through ids). */
  path?: string;
  /** Added or removed by the change (a whole layer, scene, asset or file), or changed in place. */
  status: 'added' | 'removed' | 'changed';
  fields: FieldChange[];
  /**
   * What kind of change it is, which decides how to compare it: added (nothing before), removed (nothing after),
   * restyled (the same moment looks different: lay one over the other), retimed (it moved in time: play each side
   * from its own entrance), or both.
   */
  change: 'added' | 'removed' | 'restyled' | 'retimed' | 'both';
  /** Where it is in each version: the scene's span, when it comes in, and a moment it has landed. */
  before?: Place;
  after?: Place;
  /** Where it is on the timeline (seconds), in the version that shows it (after, or before for a removal). */
  start?: number;
  end?: number;
  /** A moment to look at it: where it has come in and settled. */
  at?: number;
  /** What the files hold now: what the change made (after), what was there before (before: taken back), or neither. */
  now: 'after' | 'before' | 'moved';
  decision?: 'accepted' | 'rolled_back';
  /** The feedback a person gave when taking it back: the note it became. */
  note?: string;
  /** An element that went from one nested composition to another (like a renamed file in a code diff): the one it was in. */
  was?: { scene: string };
  /** Where the film plays differently for it, on the clock both versions play on (ops/plays.ts); asked for with `plays`. */
  plays?: Play[];
  /** The feedback this element's change answers, as the agent named it: keeping it resolves that feedback. */
  feedback?: FeedbackLink[];
};
/** A piece of feedback a change answers, with enough to show it beside the change. */
export type FeedbackLink = {
  id: string;
  text: string;
  status: 'open' | 'resolved';
  verdict?: 'good' | 'bad';
  author: string;
  /** The composition it was said on (where review_note marks it resolved). */
  composition?: string;
};

const fileOf = (u: { kind: string; composition?: string; asset?: string; file: string }) => u.file;
const rel = (kind: 'compositions' | 'assets', name: string) => `${kind}/${name}.json`;

/** A tracked file as it was in a version (undefined when it did not exist). */
export function fileAt(p: Project, version: Version, file: string): unknown {
  if (version === 'now') {
    const abs = path.join(p.dir, file);
    if (!fs.existsSync(abs)) return undefined;
    const text = fs.readFileSync(abs, 'utf8');
    return file.endsWith('.json') ? history.current(file, JSON.parse(text)) : text;
  }
  return history.get(p, version).tree[file] ? history.show(p, version, file) : undefined;
}
function assetsAt(p: Project, version: Version): Record<string, Asset> {
  if (version === 'now') return p.assets();
  const tree = history.get(p, version).tree;
  return Object.fromEntries(
    Object.keys(tree)
      .filter((f) => f.startsWith('assets/') && f.endsWith('.json'))
      .map((f) => [f.slice('assets/'.length, -'.json'.length), history.show(p, version, f) as Asset]),
  );
}

/** What the stage paints for a composition or an asset as it was in a version. */
export function stageDocAt(
  p: Project,
  version: Version,
  target: { composition?: string; asset?: string; lang?: string; only?: { unit: string; on: Version } },
): Doc {
  if (target.only) return stageDocOnly(p, version, target.only.on, target.only.unit, target);
  if (target.asset) {
    const a = assetsAt(p, version)[target.asset];
    if (!a) throw new Error(`asset "${target.asset}" is not in version ${version}`);
    return p.assetDoc(target.asset, target.lang, a);
  }
  const doc = fileAt(p, version, rel('compositions', target.composition || '')) as Doc | undefined;
  if (!doc) throw new Error(`composition "${target.composition}" is not in version ${version}`);
  return p.stageDocOf(doc, assetsAt(p, version), target.lang, target.composition);
}

/** One element before, everything else after: the version `on` with only that element of the change from..on as it
 * was at `from`. Before and after then differ in that element alone, however much else the change did. An element that
 * is a whole file (or a file that is new or gone) is the version `from` itself. */
function stageDocOnly(p: Project, from: Version, on: Version, id: string, target: { composition?: string; asset?: string; lang?: string }): Doc {
  const plain = { composition: target.composition, asset: target.asset, lang: target.lang };
  const u = changes(p, from, on).units.find((x) => x.id === id);
  if (!u || u.fields.some((x) => x.path === '/')) return stageDocAt(p, from, plain);
  const assets = { ...assetsAt(p, on) };
  const file = rel('compositions', target.composition || '');
  let doc = fileAt(p, on, file) as Doc | undefined;
  const before = fileAt(p, from, u.file);
  if (u.kind === 'asset' && u.asset) {
    const a = structuredClone(assets[u.asset]) as unknown;
    for (const x of u.fields) setAt(a, x.path, valueAt(before, x.path), before);
    assets[u.asset] = a as Asset;
  } else if (u.file === file && doc) {
    doc = structuredClone(doc);
    for (const x of u.fields) setAt(doc, x.path, valueAt(before, x.path), before);
  } else return stageDocAt(p, on, plain);
  if (target.asset) {
    const a = assets[target.asset];
    if (!a) throw new Error(`asset "${target.asset}" is not in version ${on}`);
    return p.assetDoc(target.asset, target.lang, a);
  }
  if (!doc) throw new Error(`composition "${target.composition}" is not in version ${on}`);
  return p.stageDocOf(doc, assets, target.lang);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Which element a field of a document belongs to: an element (or a composition nested in it) by its id, under the
 * composition it is in, the composition itself, an asset or a file. */
function unitOf(file: string, field: string): Omit<Unit, 'status' | 'fields' | 'now' | 'change'> | null {
  const comp = /^compositions\/(.+)\.json$/.exec(file)?.[1];
  if (comp !== undefined) {
    if (field.startsWith('/notes')) return null; // comments are not the change, they outlive versions
    const seg = field.split('/').slice(1);
    const chain: string[] = [];
    let i = 0;
    while (seg[i] === 'elements' && seg[i + 1] !== undefined) {
      chain.push(seg[i + 1]);
      i += 2;
    }
    if (!chain.length) return { id: `c:${comp}`, file, kind: 'composition', composition: comp };
    const layer = chain[chain.length - 1],
      scene = chain[chain.length - 2];
    const at = '/' + seg.slice(0, i).join('/');
    return { id: `c:${comp}/${scene ? scene + '/' : ''}${layer}`, file, kind: 'layer', composition: comp, ...(scene ? { scene } : {}), layer, path: at };
  }
  const asset = /^assets\/(.+)\.json$/.exec(file)?.[1];
  if (asset !== undefined) return { id: `a:${asset}`, file, kind: 'asset', asset };
  return { id: `f:${file}`, file, kind: 'file' };
}
/** The path of the element itself: a field at exactly this path is the whole element coming or going. */
const elementPath = (u: Pick<Unit, 'kind' | 'path'>) => (u.kind === 'layer' ? (u.path ?? '/') : '/');

type Decision = { at: string; from: string; to: string; unit: string; decision: 'accepted' | 'rolled_back'; note?: string };
const reviewsFile = (p: Project) => path.join(p.dir, 'history', 'reviews.jsonl');
function decisions(p: Project, from: string, to: string): Map<string, Decision> {
  const f = reviewsFile(p);
  const out = new Map<string, Decision>();
  if (!fs.existsSync(f)) return out;
  // a decision counts on any stretch that shares a commit with the one it was made on: kept in one step of the history,
  // it is kept in the agent's whole batch too, and the other way round (the latest decision wins)
  const at = new Map(history.commits(p).map((c, k) => [c.id, k] as const));
  const ix = (v: string) => (v === 'now' ? Infinity : (at.get(v) ?? -1));
  const [a, b] = [ix(from), ix(to)];
  for (const l of fs.readFileSync(f, 'utf8').split('\n').filter(Boolean)) {
    const d = JSON.parse(l) as Decision;
    if ((d.from === from && d.to === to) || (ix(d.from) < b && ix(d.to) > a)) out.set(d.unit, d);
  }
  return out;
}
function decide(p: Project, d: Omit<Decision, 'at'>) {
  fs.mkdirSync(path.dirname(reviewsFile(p)), { recursive: true });
  fs.appendFileSync(reviewsFile(p), JSON.stringify({ at: new Date().toISOString(), ...d }) + '\n');
}

/** Compositions compiled as they were in a version, kept for one request: every unit of a change, and every change of
 * a list of them, asks where it sits in the same few, and compiling one reads the project's taste and assets again. */
type Compiled = Map<string, ReturnType<typeof MG.compile> | null>;
function compiledAt(p: Project, version: Version, composition: string, cache: Compiled) {
  const key = `${version}\0${composition}`;
  if (!cache.has(key)) {
    try {
      cache.set(key, MG.compile(stageDocAt(p, version, { composition }), p.tokens()));
    } catch {
      cache.set(key, null);
    }
  }
  return cache.get(key) ?? undefined;
}

/** A change to a nested composition that only touched how it comes in (its transition): looked at, it is the cut, not
 * the whole of it. */
const onlyTransition = (u: Unit) =>
  u.kind === 'layer' && u.status === 'changed' && u.fields.length > 0 && u.fields.every((f) => f.path.startsWith(`${u.path}/transition`));
/** How long the transition into a nested composition runs on one side (a cut, or none: 0). */
const transitionDur = (s: { transition?: { type: string; dur?: number } }) => (s.transition && s.transition.type !== 'cut' ? (s.transition.dur ?? 0) : 0);
/** How long the transition into the unit's nested composition runs in a version, compiled (its `dur` in frames or beats too). */
function transitionAt(p: Project, version: Version, u: Unit, cache: Compiled): number {
  const c = compiledAt(p, version, u.composition!, cache);
  const g = c && u.layer ? MG.groupOf(c, u.layer) : undefined;
  return g ? transitionDur(g) : 0;
}
/** Where an element (or a nested composition) is on the timeline of a composition in a version. A nested composition
 * whose transition alone changed is placed on the cut into it, the transition and a little either side, as long as the
 * longer of the two sides' (`dur`): the rest of it is the same on both. */
function placeOf(p: Project, version: Version, u: Unit, cache: Compiled = new Map(), dur?: number): Place | undefined {
  if (!u.composition || !u.layer) return undefined;
  try {
    const c = compiledAt(p, version, u.composition, cache);
    if (!c) return undefined;
    const g = MG.groupOf(c, u.layer);
    const l = g ? undefined : MG.layerOf(c, u.layer);
    const s = g ?? l;
    if (!s) return undefined;
    if (g && onlyTransition(u)) {
      const d = Math.max(dur ?? 0, transitionDur(g));
      const pad = Math.max(0.25, d / 2);
      const r = (x: number) => +x.toFixed(3);
      // stop halfway through the transition, where the two ways in differ most (on a cut both ways: just after it)
      const mid = Math.min(g.end - 1 / c.meta.fps, g.start + (d > 0 ? d / 2 : 2 / c.meta.fps));
      return { start: r(Math.max(0, g.start - pad)), end: r(Math.min(g.end, g.start + d + pad)), enter: r(g.start), at: r(mid) };
    }
    const steps = (l?.anim ?? []).map((a) => a.at);
    // when it comes in: its first step (never before it starts)
    const enter = s.start + Math.max(0, steps.length ? Math.min(...steps) : 0);
    // where its entrance has landed: the latest step that starts in the first part of it, plus a beat
    const early = steps.filter((t) => t < (s.end - s.start) * 0.6);
    const landed = Math.min(s.end - 1 / c.meta.fps, s.start + (early.length ? Math.max(...early) : 0) + 0.8);
    const r = (x: number) => +x.toFixed(3);
    // the composition it is in, and when its transition in has played: a moment before that shows the shot going out
    const parent = l?.group ? MG.groupOf(c, l.group) : undefined;
    const clear = parent ? Math.min(s.end - 1 / c.meta.fps, parent.start + transitionDur(parent)) : undefined;
    return {
      start: r(s.start),
      end: r(s.end),
      enter: r(enter),
      at: r(Math.max(s.start, landed)),
      ...(clear !== undefined && clear > s.start ? { clear: r(clear) } : {}),
    };
  } catch {
    return undefined;
  }
}
/** A field that says when, not how it looks. */
const TIMING = /\/(start|end|at|dur|duration|delay|stagger|transition|by|offset|to)(\/|$)/;
/** Every leaf that differs between two values, arrays by position (to tell a moved step from a changed one). */
function leaves(a: unknown, b: unknown, at: string): string[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  const box = (x: unknown) => !!x && typeof x === 'object';
  if (box(a) && box(b) && Array.isArray(a) === Array.isArray(b)) {
    const o = a as Record<string, unknown>,
      p = b as Record<string, unknown>;
    return [...new Set([...Object.keys(o), ...Object.keys(p)])].flatMap((k) => leaves(o[k], p[k], `${at}/${k}`));
  }
  return [at];
}
function kindOf(u: Unit, before?: Place, after?: Place): Unit['change'] {
  if (u.status !== 'changed') return u.status;
  // a layer gone to another scene: how it looked there against how it looks here
  const paths = u.was
    ? leaves(u.fields.find((f) => f.after === undefined)?.before, u.fields.find((f) => f.before === undefined)?.after, '')
    : u.fields.flatMap((f) => leaves(f.before, f.after, f.path));
  const moved =
    !!before &&
    !!after &&
    (Math.abs(before.enter - after.enter) > 0.001 || Math.abs(before.start - after.start) > 0.001 || Math.abs(before.end - after.end) > 0.001);
  const retimed = moved || paths.some((x) => TIMING.test(x));
  const restyled = paths.some((x) => !TIMING.test(x));
  return retimed && restyled ? 'both' : retimed ? 'retimed' : 'restyled';
}

/** A layer taken out of one scene and put in another is one move, not a removal and an addition (as a code diff
 * finds a renamed file): the same layer id, or the same layer under a new id, in the same composition. */
function pairMoves(units: Map<string, Unit>) {
  const whole = (u: Unit) => u.fields.find((f) => f.path === elementPath(u));
  const strip = (x: unknown) => (x && typeof x === 'object' ? JSON.stringify({ ...(x as object), id: undefined }) : '');
  const gone = [...units.values()].filter((u) => u.kind === 'layer' && u.status === 'removed' && whole(u));
  for (const u of [...units.values()].filter((x) => x.kind === 'layer' && x.status === 'added' && whole(x))) {
    const after = whole(u)!.after;
    const i = gone.findIndex(
      (g) => g.composition === u.composition && g.scene !== u.scene && (g.layer === u.layer || strip(whole(g)!.before) === strip(after)),
    );
    if (i < 0) continue;
    const g = gone.splice(i, 1)[0];
    units.delete(g.id);
    units.set(u.id, { ...u, status: 'changed', was: { scene: g.scene ?? '' }, fields: [...g.fields, ...u.fields] });
  }
}

/** A composition's own fields that only name it: changing them plays the same. */
const NAMING = /^\/meta\/(name|label|icon|description|tags)(\/|$)/;
/** Where a unit plays differently (ops/plays.ts): an element sampled on both sides, a whole composition added, removed
 * or set otherwise; an asset or a file, through the elements that show it, says nothing of its own. */
function playsOfUnit(p: Project, from: Version, to: Version, u: Unit, cache: Compiled): Play[] | undefined {
  if (!u.composition) return undefined;
  const before = u.status === 'added' && u.kind === 'composition' ? undefined : compiledAt(p, from, u.composition, cache);
  const after = u.status === 'removed' && u.kind === 'composition' ? undefined : compiledAt(p, to, u.composition, cache);
  if (u.kind === 'composition') {
    if (u.status === 'changed' && u.fields.every((f) => NAMING.test(f.path))) return [];
    return wholeOf(before, after, u.status);
  }
  if (u.kind !== 'layer' || !u.layer) return undefined;
  try {
    return playsOf(before, after, u.layer);
  } catch {
    return undefined;
  }
}

/** The `changes` operation's input (ops/registry.ts). */
export const CHANGES_INPUT = {
  type: 'object' as const,
  properties: {
    from: { type: 'string', description: 'Commit to start from' },
    to: { type: 'string', description: 'Commit to end at (default: now)' },
    commit: { type: 'string', description: 'One commit alone' },
    plays: {
      type: 'boolean',
      description:
        'Also say where each unit plays differently (plays: stretches of seconds on the clock both versions play on, each added, removed or changed); empty when it plays the same',
    },
  },
};

/** What changed from one version to another, element by element, with what a person decided about each. `plays` also
 * samples where each one plays differently (the compare tab's play bar), which costs a pass over its frames. */
export function changes(p: Project, from: string, to: Version = 'now', compiled: Compiled = new Map(), o: { plays?: boolean } = {}) {
  const fromId = history.get(p, from).id;
  const toId = to === 'now' ? 'now' : history.get(p, to).id;
  const d = history.diff(p, fromId, toId === 'now' ? undefined : toId);
  const units = new Map<string, Unit>();
  for (const f of d.files) {
    const fields = f.path.endsWith('.json') ? f.changes : [{ path: '/', before: fileAt(p, fromId, f.path), after: fileAt(p, toId, f.path) }];
    // a whole JSON file coming or going: one unit for the file (a new composition, a deleted asset)
    if (f.status !== 'changed') {
      const base = unitOf(f.path, '/')!;
      units.set(base.id, {
        ...base,
        status: f.status as 'added' | 'removed',
        change: f.status as 'added' | 'removed',
        fields: [{ path: '/', before: fileAt(p, fromId, f.path), after: fileAt(p, toId, f.path) }],
        now: 'after',
      });
      continue;
    }
    for (const x of fields) {
      const base = unitOf(f.path, x.path);
      if (!base) continue;
      const u = units.get(base.id) ?? { ...base, status: 'changed' as const, change: 'restyled' as const, fields: [], now: 'after' as const };
      u.fields.push(x);
      if (x.path === elementPath(u)) u.status = x.before === undefined ? 'added' : x.after === undefined ? 'removed' : 'changed';
      units.set(u.id, u);
    }
  }
  pairMoves(units);
  const links = linksOf(p, fromId, toId, units);
  const basis = basisOf(p, fromId, toId, units);
  const said = decisions(p, fromId, toId);
  const nowFiles = new Map<string, unknown>();
  const current = (file: string) => {
    if (!nowFiles.has(file)) nowFiles.set(file, fileAt(p, 'now', file));
    return nowFiles.get(file);
  };
  const order = { composition: 0, layer: 2, asset: 3, file: 4 };
  return {
    from: fromId,
    to: toId,
    units: [...units.values()]
      .map((u) => {
        const doc = current(fileOf(u));
        const at = (x: FieldChange) => (x.path === '/' ? doc : valueAt(doc, x.path));
        const now = u.fields.every((x) => same(at(x), x.after)) ? 'after' : u.fields.every((x) => same(at(x), x.before)) ? 'before' : 'moved';
        const dec = said.get(u.id);
        // a transition changed: both sides placed on the stretch of the longer one
        const dur = onlyTransition(u) ? Math.max(transitionAt(p, fromId, u, compiled), transitionAt(p, toId, u, compiled)) : undefined;
        const before = u.status === 'added' ? undefined : placeOf(p, fromId, u, compiled, dur);
        const after = u.status === 'removed' ? undefined : placeOf(p, toId, u, compiled, dur);
        const shown = after ?? before;
        const plays = o.plays ? playsOfUnit(p, fromId, toId, u, compiled) : undefined;
        return {
          ...u,
          now,
          change: kindOf(u, before, after),
          ...(before ? { before } : {}),
          ...(after ? { after } : {}),
          ...(shown ? { start: shown.start, end: shown.end, at: shown.at } : {}),
          ...(plays ? { plays } : {}),
          ...(dec ? { decision: dec.decision, ...(dec.note ? { note: dec.note } : {}) } : {}),
          ...(links.units.get(u.id)?.size ? { feedback: [...links.units.get(u.id)!.keys()].flatMap((id) => linkOf(links.feedback.get(id))) } : {}),
        } as Unit;
      })
      .sort(
        (a, b) =>
          (a.composition ?? a.asset ?? a.file).localeCompare(b.composition ?? b.asset ?? b.file) ||
          order[a.kind] - order[b.kind] ||
          (a.start ?? 0) - (b.start ?? 0),
      ),
    ...(basis.length ? { basis } : {}),
  };
}

/** What a change was based on: each ref its commits named (ops/refs.ts), with the elements it shaped and the commits. */
export type Basis = { ref: string; units: string[]; commits: string[] };
function basisOf(p: Project, from: string, to: string, units: Map<string, Unit>): Basis[] {
  const all = history.commits(p);
  const ix = (v: string) => (v === 'now' ? all.length - 1 : all.findIndex((c) => c.id === v));
  // an element moved to another scene is one unit under its new id
  const unitFor = (id: string) =>
    units.get(id) ?? [...units.values()].find((u) => u.was && id === `c:${u.composition}/${u.was.scene ? u.was.scene + '/' : ''}${u.layer}`);
  const out = new Map<string, Basis>();
  for (const c of all.slice(ix(from) + 1, ix(to) + 1)) {
    if (!c.basis?.length) continue;
    const hit = touched(p, c).flatMap((id) => unitFor(id)?.id ?? []);
    for (const ref of c.basis) {
      const b = out.get(ref) ?? { ref, units: [], commits: [] };
      b.units = [...new Set([...b.units, ...hit])];
      b.commits.push(c.id);
      out.set(ref, b);
    }
  }
  return [...out.values()];
}

// ---- writing a value at a history path: items with ids by id; a missing item comes back where it was
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const byId = (x: unknown): x is { id: string }[] => Array.isArray(x) && x.every((y) => isObj(y) && typeof y.id === 'string');
/** Sets `path` in `doc` to `value` (undefined removes it). `like` is a document where the path exists, to place an item
 * that has to come back at the position it had there. Returns false when the parent of the path is gone. */
function setAt(doc: unknown, field: string, value: unknown, like: unknown): boolean {
  const segs = field.split('/').slice(1);
  let at: unknown = doc;
  let ref: unknown = like;
  for (let i = 0; i < segs.length; i++) {
    const k = segs[i]!;
    const last = i === segs.length - 1;
    if (byId(at)) {
      const arr = at as { id: string }[];
      const j = arr.findIndex((x) => x.id === k);
      if (last) {
        if (value === undefined) {
          if (j >= 0) arr.splice(j, 1);
        } else if (j >= 0) arr[j] = structuredClone(value) as { id: string };
        else {
          // where it was among the items that are still here
          const refArr = byId(ref) ? ref : [];
          const was = refArr.findIndex((x) => x.id === k);
          const before = refArr.slice(0, Math.max(0, was)).map((x) => x.id);
          const after = arr.reduce((n, x, idx) => (before.includes(x.id) ? idx + 1 : n), 0);
          arr.splice(after, 0, structuredClone(value) as { id: string });
        }
        return true;
      }
      if (j < 0) return false;
      at = arr[j];
      ref = byId(ref) ? ref.find((x) => x.id === k) : undefined;
      continue;
    }
    if (!isObj(at) && !Array.isArray(at)) return false;
    const o = at as Record<string, unknown>;
    if (last) {
      if (value === undefined) delete o[k];
      else o[k] = structuredClone(value);
      return true;
    }
    if (o[k] === undefined) {
      if (value === undefined) return true;
      o[k] = {};
    }
    at = o[k];
    ref = isObj(ref) || Array.isArray(ref) ? (ref as Record<string, unknown>)[k] : undefined;
  }
  return false;
}

/**
 * Takes elements back to what they were before the change, in the files as they are now (everything else stays).
 * Returns the files written and the fields that could not be put back (their element is gone since).
 */
export function rollback(p: Project, from: string, to: Version, ids: string[]) {
  const all = changes(p, from, to);
  const chosen = all.units.filter((u) => ids.includes(u.id));
  const missing = ids.filter((id) => !chosen.some((u) => u.id === id));
  if (missing.length) throw new Error(`no change to "${missing.join('", "')}" in ${from}..${to} (changes lists them)`);
  const next = new Map<string, unknown>();
  const skipped: string[] = [];
  for (const u of chosen) {
    if (!next.has(u.file)) next.set(u.file, structuredClone(fileAt(p, 'now', u.file)));
    const before = fileAt(p, all.from, u.file);
    for (const x of u.fields) {
      if (x.path === '/') next.set(u.file, structuredClone(before));
      else if (next.get(u.file) === undefined || !setAt(next.get(u.file), x.path, valueAt(before, x.path), before)) skipped.push(`${u.id}${x.path}`);
    }
  }
  // a broken document is never written: every composition must still compile with the assets as they will be
  const assets = { ...p.assets() };
  for (const [f, v] of next) {
    const a = /^assets\/(.+)\.json$/.exec(f)?.[1];
    if (a) {
      if (v === undefined) delete assets[a];
      else assets[a] = v as Asset;
    }
  }
  for (const [f, v] of next)
    if (f.startsWith('compositions/') && v !== undefined) MG.compile({ ...(v as Doc), assets: { ...assets, ...(v as Doc).assets } }, p.tokens());
  for (const [f, v] of next) {
    const abs = path.join(p.dir, f);
    if (v === undefined) fs.rmSync(abs, { force: true });
    else {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, typeof v === 'string' ? v : JSON.stringify(v, null, 2) + '\n');
    }
  }
  return { from: all.from, to: all.to, units: chosen, files: [...next.keys()], skipped };
}

/** What a tuned value says, in the words the agent reads: the element, the field, its value and the person's. */
export function tunedText(units: Pick<Unit, 'id' | 'kind' | 'composition' | 'asset' | 'scene' | 'layer' | 'file' | 'was' | 'path'>[], t: Tuned[]) {
  return t
    .map((x) => {
      const u = units.find((y) => y.id === x.unit);
      const field = u?.path && x.path.startsWith(u.path + '/') ? x.path.slice(u.path.length + 1).replaceAll('/', '.') : x.path;
      return `${u ? label(u) : x.unit} ${field}：agent 给 ${JSON.stringify(x.agent)}，我调到 ${JSON.stringify(x.person)}`;
    })
    .join('；');
}

/**
 * A person tunes values of an agent's change before keeping it (a position a little off, a size a little small): each
 * value is written into the file as it is now. Only values inside the fields the change touched can be tuned. Returns
 * what each was (the agent's value) and what it is now.
 */
export function tune(p: Project, from: string, to: Version, values: { unit: string; path: string; value: unknown }[]) {
  const all = changes(p, from, to);
  const next = new Map<string, unknown>();
  const out: Tuned[] = [];
  for (const v of values) {
    const u = all.units.find((x) => x.id === v.unit);
    if (!u) throw new Error(`no change to "${v.unit}" in ${all.from}..${all.to} (changes lists them)`);
    if (!u.fields.some((f) => f.path !== '/' && (v.path === f.path || v.path.startsWith(f.path + '/'))))
      throw new Error(`${v.path} is not a field the change to ${v.unit} touched`);
    if (!next.has(u.file)) next.set(u.file, structuredClone(fileAt(p, 'now', u.file)));
    const doc = next.get(u.file);
    const agent = valueAt(fileAt(p, all.to, u.file), v.path);
    if (doc === undefined || !setAt(doc, v.path, v.value, doc)) throw new Error(`${v.path} is gone from ${u.file}`);
    if (JSON.stringify(agent) !== JSON.stringify(v.value)) out.push({ unit: u.id, path: v.path, agent, person: v.value });
  }
  const assets = p.assets();
  for (const [f, v] of next) if (f.startsWith('compositions/')) MG.compile({ ...(v as Doc), assets: { ...assets, ...(v as Doc).assets } }, p.tokens());
  for (const [f, v] of next) fs.writeFileSync(path.join(p.dir, f), JSON.stringify(v, null, 2) + '\n');
  return out;
}

/** Records what a person decided about elements of a change. */
export function record(p: Project, from: string, to: string, ids: string[], decision: Decision['decision'], notes: Record<string, string> = {}) {
  // "now" is the version at the time of deciding: a later change is not covered by it
  const end = to === 'now' ? (history.head(p)?.id ?? to) : to;
  for (const unit of ids) decide(p, { from, to: end, unit, decision, ...(notes[unit] ? { note: notes[unit] } : {}) });
}

/** Words for an element, for messages and the Studio. */
export function label(u: Pick<Unit, 'kind' | 'composition' | 'asset' | 'scene' | 'layer' | 'file' | 'was'>) {
  if (u.kind === 'layer') return `${u.was ? `${u.was.scene || '·'} → ` : ''}${u.scene ? `${u.scene} › ` : ''}${u.layer}`;
  if (u.kind === 'composition') return `${u.composition} 整体`;
  if (u.kind === 'asset') return `素材 ${u.asset}`;
  return u.file;
}

// ---- batches: an agent's run of commits, reviewed as one change (a reply in MOGA's conversation, or what an agent
// connected over MCP or the CLI did between two things anyone else did)
export type Batch = {
  from: string;
  to: string;
  at: string;
  /** Who: in a MOGA conversation (chat and turn), or an agent outside it (its program and surface). */
  by: { chat: string; message: string } | null;
  client?: string;
  surface?: string;
  /** Its commits and what each said it did, oldest first. */
  commits: string[];
  messages: string[];
  units: number;
  /** Units no one has decided on yet and still as the agent left them. */
  pending: Unit[];
};
const NOT_WORK = new Set(['undo', 'redo', 'revert', 'restore', 'review_change', 'edit_change', 'start', 'outside', 'snapshot']);
const keyOf = (a: history.Author) => (a.by ? `turn:${a.by.chat}/${a.by.message}` : a.session ? `session:${a.session}` : `${a.surface ?? ''}:${a.client ?? ''}`);
/** The agent's batches, newest first: each run of commits by one agent turn or connection, broken by anyone else's. */
export function batches(p: Project, o: { limit?: number; pending?: boolean } = {}): Batch[] {
  const all = history.commits(p);
  const runs: history.Commit[][] = [];
  for (const c of all) {
    const work = c.author.kind === 'agent' && !NOT_WORK.has(c.op) && c.changes.length > 0;
    const last = runs.at(-1);
    if (!work) {
      if (last && last.length) runs.push([]);
      continue;
    }
    if (last && last.length && keyOf(last.at(-1)!.author) === keyOf(c.author)) last.push(c);
    else runs.push([c]);
  }
  const out: Batch[] = [];
  const compiled: Compiled = new Map();
  for (const run of runs.filter((r) => r.length && r[0]!.parent).reverse()) {
    if (out.length >= (o.limit ?? 20)) break;
    const first = run[0]!,
      last = run.at(-1)!;
    const c = changes(p, first.parent!, last.id, compiled);
    const pending = c.units.filter((u) => !u.decision && u.now === 'after');
    if (o.pending && !pending.length) continue;
    out.push({
      from: c.from,
      to: c.to,
      at: last.at,
      by: last.author.by ?? null,
      ...(last.author.client ? { client: last.author.client } : {}),
      ...(last.author.surface ? { surface: last.author.surface } : {}),
      commits: run.map((x) => x.id),
      messages: run.map((x) => x.message),
      units: c.units.length,
      pending,
    });
  }
  return out;
}

// ---- which feedback a change answers, and what keeping it means for that feedback
/** The units a commit changed, by id. */
function touched(p: Project, c: history.Commit): string[] {
  if (!c.parent) return [];
  const ids = new Set<string>();
  for (const f of history.diff(p, c.parent, c.id).files) {
    if (f.status !== 'changed' || !f.path.endsWith('.json')) {
      const u = unitOf(f.path, '/');
      if (u) ids.add(u.id);
      continue;
    }
    for (const x of f.changes) {
      const u = unitOf(f.path, x.path);
      if (u) ids.add(u.id);
    }
  }
  return [...ids];
}
/** Whether a piece of feedback is about this element: the same element (or the nested composition it is in), composition or asset. */
function about(e: Example, u: Pick<Unit, 'kind' | 'composition' | 'asset' | 'scene' | 'layer'>): boolean {
  if (e.asset && !e.composition) return u.asset === e.asset;
  if (e.composition !== u.composition) return false;
  // element ids are unique in a composition: feedback on a nested composition is about it and what it holds
  if (e.layer) return u.layer === e.layer || u.scene === e.layer;
  return true;
}
const linkOf = (e: Example | undefined): FeedbackLink[] =>
  e
    ? [
        {
          id: e.id,
          text: e.note,
          status: statusOf(e),
          ...(e.verdict ? { verdict: e.verdict } : {}),
          author: e.author,
          ...(e.composition ? { composition: e.composition } : {}),
        },
      ]
    : [];

/**
 * Which feedback each element of from..to answers, and through which commits: what an agent named on a commit
 * (`feedback` on the operation), or a fix a note's thread points at (resolve_note). A commit that changed several
 * elements gives the feedback to the ones it is about (same layer, scene…), or to all of them when none is.
 */
function linksOf(p: Project, from: string, to: string, units: Map<string, Unit>) {
  const all = history.commits(p);
  const ix = (v: string) => (v === 'now' ? all.length - 1 : all.findIndex((c) => c.id === v));
  const range = all.slice(ix(from) + 1, ix(to) + 1);
  const out = { units: new Map<string, Map<string, string[]>>(), feedback: new Map<string, Example>() };
  if (!range.length) return out;
  const lib = new Library(p);
  const examples = new Map(lib.examples({ all: true }).map((e) => [e.id, e] as const));
  const fromThreads = new Map<string, string[]>();
  for (const e of examples.values()) for (const r of e.thread ?? []) if (r.commit) fromThreads.set(r.commit, [...(fromThreads.get(r.commit) ?? []), e.id]);
  for (const c of range) {
    const ids = [...new Set([...(c.feedback ?? []), ...(fromThreads.get(c.id) ?? [])])].filter((id) => examples.has(id));
    if (!ids.length) continue;
    // an element moved to another scene is one unit under its new id
    const hit = touched(p, c)
      .map((id) => units.get(id) ?? [...units.values()].find((u) => u.was && id === `c:${u.composition}/${u.was.scene ? u.was.scene + '/' : ''}${u.layer}`))
      .filter((u): u is Unit => !!u);
    for (const id of ids) {
      const e = examples.get(id)!;
      out.feedback.set(id, e);
      const mine = hit.filter((u) => about(e, u));
      for (const u of mine.length ? mine : hit) {
        const m = out.units.get(u.id) ?? new Map<string, string[]>();
        m.set(id, [...new Set([...(m.get(id) ?? []), c.id])]);
        out.units.set(u.id, m);
      }
    }
  }
  return out;
}

/**
 * After a person decided on elements of a change: the feedback those elements answer hears of it. Kept, and every
 * element that answers it kept: the change is on the feedback's thread and what it set is kept, but the feedback stays
 * open (review "waiting") until the person marks it resolved, as a change kept can be only part of a fix. Taken back:
 * the feedback opens again, with the reason in its thread. Either way the change is an attempt in the feedback's
 * record, with each element before and after; the attempt that was the last kept one when it was resolved is its fix.
 */
export function settle(p: Project, from: string, to: string, ids: string[], decision: Decision['decision'], why?: string, tuned: Tuned[] = []) {
  const all = changes(p, from, to);
  const units = new Map(all.units.map((u) => [u.id, u] as const));
  const links = linksOf(p, all.from, all.to === 'now' ? 'now' : all.to, units);
  const out = { answered: [] as string[], reopened: [] as string[], waiting: [] as string[] };
  const fbs = [...new Set(ids.flatMap((id) => [...(links.units.get(id)?.keys() ?? [])]))];
  if (!fbs.length) return out;
  const lib = new Library(p);
  const at = new Date().toISOString();
  for (const id of fbs) {
    const mine = all.units.filter((u) => links.units.get(u.id)?.has(id));
    const commits = [...new Set(mine.flatMap((u) => links.units.get(u.id)!.get(id)!))];
    const order = new Map(history.commits(p).map((c, k) => [c.id, k] as const));
    commits.sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
    const message = commits.map((c) => history.get(p, c).message).join('；');
    const chosen = decision === 'accepted' ? mine : mine.filter((u) => ids.includes(u.id));
    if (decision === 'accepted' && !mine.every((u) => u.decision === 'accepted')) {
      out.waiting.push(id);
      continue;
    }
    const e = lib.example(id);
    const attempt: Attempt = {
      at,
      outcome: decision,
      from: all.from,
      to: all.to,
      commits,
      message,
      units: chosen.map((u) => ({
        id: u.id,
        fields: u.fields.map((f) => ({ path: f.path, ...('before' in f ? { before: f.before } : {}), ...('after' in f ? { after: f.after } : {}) })),
      })),
      ...(why ? { why } : {}),
      ...(tuned.some((t) => mine.some((u) => u.id === t.unit)) ? { tuned: tuned.filter((t) => mine.some((u) => u.id === t.unit)) } : {}),
    };
    // the same verdict on the same change again (a second press) is one attempt
    const last = e.attempts?.at(-1);
    if (last && last.from === attempt.from && last.to === attempt.to && last.outcome === attempt.outcome) e.attempts!.pop();
    e.attempts = [...(e.attempts ?? []), attempt];
    if (decision === 'accepted') {
      // keeping a change is not saying the feedback is done: it may be only part of the way there. The feedback stays
      // open with the change on its thread, and waits for the person to mark it resolved (review_note)
      e.thread = [...(e.thread ?? []), { author: 'agent', text: message || '改好了', at, commit: commits.at(-1)! }];
      // what the person tuned before keeping it says where the agent was a little off, and why it is this way now
      if (attempt.tuned) e.thread.push({ author: 'person', text: `留下了，但微调了：${tunedText(mine, attempt.tuned)}`, at });
      Object.assign(e, { review: 'waiting' });
      if (e.composition) e.keep = keepOf(p, e.composition, e.thread);
      out.answered.push(id);
    } else {
      e.thread = [...(e.thread ?? []), { author: 'person', text: why || '没改对，退回了', at }];
      Object.assign(e, { status: 'open', review: 'rejected' });
      out.reopened.push(id);
    }
    lib.save(e);
  }
  return out;
}
/** Where the elements a piece of feedback was fixed by sit on the timeline, in the version they were kept in. */
export function spanOf(p: Project, from: string, to: string, unitIds: string[]): { composition: string; from: number; to: number } | undefined {
  const us = changes(p, from, to).units.filter((u) => unitIds.includes(u.id) && u.composition && u.start !== undefined && u.end !== undefined);
  if (!us.length) return undefined;
  return { composition: us[0]!.composition!, from: Math.min(...us.map((u) => u.start!)), to: Math.max(...us.map((u) => u.end!)) };
}
