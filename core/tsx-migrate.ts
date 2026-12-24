// The TSX format's 1.0 → 2.0 step (docs/decisions/tsx-format.md#versions, issue #1815): every layer has a time of its
// own, and its values count from its own start.
//
// In 1.0 only a group, a layer, a camera, a null, a video, a sound and a placed composition had a `start`, and what
// they wrote of themselves (their place, opacity and keys) was read on their container's clock; a shape, a text or a
// picture was timed by a group around it (`<Group id="<id>@time">`, as the timeline and engine/convert.ts wrote it),
// and what a group held was read on the group's own clock. In 2.0 every layer has `start` and `duration`, and
// everything it writes counts from its own start. So:
//
// - a `<Group>` that only places its children in time (start, duration and offset; no speed, time remap or rate)
//   gives its time to each of them: each child starts where it showed, for as long as the group let it, and its keys
//   and expressions are read on its own clock. A clock group (`<id>@time`, `<id>@sound`) left with nothing is
//   taken away;
// - everything else with a time of its own keeps it, its keys moved to count from its start;
// - a group that still changes its children's speed is kept, its children read on its clock as before.
// - a `<Track>`'s clips are kept as written: tracks came with 2.0, so they are on the composition's clock already
//   (#1896); only a clock group on a track, as the converter times a clip, folds.
//
// The picture does not change: test/tsx-migrate.test.ts draws every case with the 1.0 rules (the engine before this
// step, built by hand) and with 2.0's. What cannot be carried over is named in `notes`. Pure.

import type { TsxEl, TsxTree } from './tsx-tree.ts';
import { freeId } from './tsx-tree.ts';
import { earlier } from './tsx-retime.ts';
import { valueOf } from './tsx-values.ts';

/** The format a project is written in when moga.json says none (tsx-format.md#versions). */
export const FIRST_FORMAT = '1.0';
/** The format this MOGA writes. */
export const FORMAT = '3.0';

/** The format a project's moga.json (or a source package's `engine`) says its files are written in. */
export const formatOf = (said: unknown): string => (typeof said === 'string' ? said : FIRST_FORMAT);

/** Whether files of this format are moved to today's by this step: those of a major before 2. */
export const before2 = (format: string): boolean => Number(format.split('.')[0]) < 2;

/** Whether files of this format are moved by the 2.0 → 3.0 step ([`migrateTree3`]): those of a major before 3. */
export const before3 = (format: string): boolean => Number(format.split('.')[0]) < 3;

/** Whether files of this format are written in today's by [`migrateFrom`]: those of an earlier major. */
export const behind = (format: string): boolean => format !== FORMAT && before3(format);

/** Whether a project says a format newer than this version writes: it is not moved, nor marked older. */
export const ahead = (format: string): boolean => format !== FORMAT && !behind(format);

/** A tree written in `format` brought to today's through each step after it, in order, and what could not be carried
 * over. */
export function migrateFrom(tree: TsxTree, format: string): { tree: TsxTree; notes: string[] } {
  const notes: string[] = [];
  if (before2(format)) {
    const m = migrateTree(tree);
    tree = m.tree;
    notes.push(...m.notes);
  }
  if (before3(format)) {
    const m = migrateTree3(tree);
    tree = m.tree;
    notes.push(...m.notes);
  }
  return { tree, notes };
}

/** A path of ids (`film/a@time/a`) as it is once its file is migrated: an id that is not there any more (a clock group
 * taken away) left out where what it held is in its place. */
export function repath(tree: TsxTree, ids: string[]): string[] {
  const out: string[] = [];
  let els = tree.root;
  for (const [k, id] of ids.entries()) {
    let el = els.find((e) => e.id === id);
    // a clock group taken away: what it held is under its parent now; a sound it held has a name of its own
    if (!el && ids[k + 1] !== undefined) continue;
    el ??= els.find((e) => e.id === `${id}-sound`);
    if (!el) return ids;
    out.push(el.id);
    els = el.children;
  }
  return out;
}

/** The engine's built-in elements (engine/format/src/format.rs `tag_kind`): any other tag is a placed component. */
const BUILT_IN = new Set(
  'Composition Rect Ellipse Polygon Star Path Morph Camera Null Audio Repeat Units Outline Trim Image Shader Noise Step Video Html Union Intersect Subtract Xor Text Group Layer Row Column Grade Blur Glow Displace Emitter Solver Instances Shadow Draw Output Note Section Marker'.split(
    ' ',
  ),
);
/** What had a time of its own in 1.0. */
const TIMED_1 = new Set(['Group', 'Layer', 'Camera', 'Null', 'Video', 'Audio']);
/** Never drawn: kept as they are. */
const NOT_DRAWN = new Set(['Note', 'Section', 'Marker', 'Draw', 'Output']);
/** What a time is written with, not read on a clock. */
const TIME = new Set(['start', 'duration']);
/** A placed component's own attributes (a group's, tsx-format.md#refs); the rest are its parameters, read on its own
 * clock already. */
const INSTANCE_OWN = new Set(
  'x y position rotate rotateX rotateY scale scaleX scaleY scaleZ opacity z fixed threeD front when motionBlur motionBlurOff blur parent off solo muted locked label start duration speed offset blend mask time fps w h clip perspective originZ'.split(
    ' ',
  ),
);

const isInstance = (el: TsxEl) => !BUILT_IN.has(el.tag);
const timed1 = (el: TsxEl) => TIMED_1.has(el.tag) || isInstance(el);
const round = (n: number) => +n.toFixed(6);
const num = (n: number) => `{${round(n)}}`;

/** A number written as one, undefined when not written, null when written another way. */
function numberOf(el: TsxEl, attr: string): number | undefined | null {
  const src = el.attrs[attr];
  if (src === undefined) return undefined;
  const v = valueOf(src);
  return v.kind === 'number' ? v.n : null;
}

/** Where what is being read stands: a time τ on the new clock of its container is `τ − k` on the old one; and the
 * window it may show in, on the new clock. */
type Frame = { k: number; lo: number; hi: number };
const OPEN: Frame = { k: 0, lo: -Infinity, hi: Infinity };

/** A group that only places its children in time: its time can be given to them. */
function givesTime(el: TsxEl): boolean {
  if (el.tag !== 'Group') return false;
  if (el.attrs.time !== undefined || el.attrs.fps !== undefined) return false;
  const speed = numberOf(el, 'speed');
  return speed === undefined || speed === 1;
}

/** A clock group: one element held for its time, as the timeline and the converter wrote it. */
const isClock = (el: TsxEl) => el.tag === 'Group' && el.children.length === 1 && /@(time|sound)(-\d+)?$/.test(el.id);

type Ctx = { notes: string[]; path: string[] };

/** Each attribute read on the new clock: written for τ where it was for τ + d. */
function retimeAttrs(el: TsxEl, d: number, only: (k: string) => boolean, ctx: Ctx): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const [k, src] of Object.entries(el.attrs)) {
    if (TIME.has(k) || !only(k)) {
      attrs[k] = src;
      continue;
    }
    const r = earlier(src, d);
    if ('why' in r) {
      ctx.notes.push(`${[...ctx.path, el.id].join('/')}: ${k} is kept as written, ${round(d)} s off its time, as ${r.why}`);
      attrs[k] = src;
    } else attrs[k] = r.src;
  }
  return attrs;
}

/** One element read on the new clock, and what it holds; a clock group answers what it held. */
function element(el: TsxEl, f: Frame, ctx: Ctx): TsxEl[] {
  if (NOT_DRAWN.has(el.tag)) return [el];
  // a track came with 2.0 (#1859), so its clips are already on the composition's clock: kept as written, but for the
  // clock groups the converter times its clips with (engine/convert-core.ts), which fold as anywhere
  if (el.tag === 'Track') {
    const here = { ...ctx, path: [...ctx.path, el.id] };
    return [{ ...el, children: el.children.flatMap((c) => (isClock(c) ? element(c, f, here) : [c])) }];
  }
  const here = { ...ctx, path: [...ctx.path, el.id] };
  const start = numberOf(el, 'start');
  const duration = numberOf(el, 'duration');
  const offset = numberOf(el, 'offset');
  const speed = numberOf(el, 'speed');
  if (start === null || duration === null || (timed1(el) && (offset === null || speed === null))) {
    ctx.notes.push(`${here.path.join('/')}: its time is not written as numbers, so it is kept as written`);
    return [el];
  }
  const own = timed1(el);
  // where its own time began on the new clock in 1.0, and the window it is seen in now
  const base = (own ? (start ?? 0) : 0) + f.k;
  // 1.0 drew a clip before its start, still at `offset`: it shows from where it was first seen, its picture held there
  const from = Number.isFinite(f.lo) ? f.lo : f.k;
  const held = el.tag === 'Video' && base > from + 1e-9 && el.attrs.time === undefined;
  const lo = held ? from : own ? Math.max(base, f.lo) : f.lo;
  const hi = Math.min(f.hi, own && duration !== undefined ? base + duration : Infinity);
  const gives = givesTime(el);
  // a group that gives its time away has none left; anything else starts where it is first seen
  const newStart = gives ? 0 : Number.isFinite(lo) ? lo : own ? base : 0;
  const late = gives ? 0 : newStart - base;
  const d = newStart - f.k;
  const attrs = retimeAttrs(el, d, (k) => !isInstance(el) || INSTANCE_OWN.has(k), here);
  for (const k of ['start', 'duration', 'offset', 'speed']) if (gives) delete attrs[k];
  if (!gives) {
    if (Math.abs(newStart) > 1e-9 || el.attrs.start !== undefined) attrs.start = num(newStart);
    if (Number.isFinite(hi)) attrs.duration = num(Math.max(0, hi - newStart));
    if (hi - newStart <= 1e-9 && Number.isFinite(hi)) ctx.notes.push(`${here.path.join('/')}: it is never seen inside what holds it`);
    // shown from further in, when what held it began after it did: a clip, a sound, what a group holds
    if (
      late > 1e-9 &&
      (el.tag === 'Video' || el.tag === 'Audio' || ((el.tag === 'Group' || el.tag === 'Layer' || isInstance(el)) && el.attrs.time === undefined))
    )
      attrs.offset = num((offset ?? 0) + late * (speed ?? 1));
    if (held) {
      // seconds into its file at each moment of its own time: held at `offset` until 1.0's start, then at its speed
      delete attrs.offset;
      delete attrs.speed;
      const wait = round(base - newStart);
      const sp = speed ?? 1;
      const at0 = round(offset ?? 0);
      attrs.time = `{(t) => ${at0 ? `${at0} + ` : ''}max(0, t - ${wait})${sp === 1 ? '' : ` * ${round(sp)}`}}`;
    }
    // a page plays in its own time: from as far in as it was
    if (el.tag === 'Html' && Math.abs(d) > 1e-9) attrs.offset = num((numberOf(el, 'offset') ?? 0) + d);
  }
  const out: TsxEl = { ...el, attrs };
  if (el.tag === 'Layer') return [out];
  let inner: Frame;
  if (gives) {
    // what it holds was read on its clock: 1.0's `t − start + offset`
    const s = start ?? 0;
    inner = { k: s + f.k - (offset ?? 0), lo: start === undefined ? f.lo : Math.max(f.lo, s + f.k), hi };
  } else if (own) inner = OPEN;
  else inner = { k: -d, lo: -Infinity, hi: Infinity };
  out.children = el.children.flatMap((c) => element(c, inner, here));
  if (gives && isClock(el) && Object.keys(attrs).every((k) => k === 'id')) {
    const [only] = out.children;
    if (only && /@sound(-\d+)?$/.test(el.id)) {
      const name = el.id.replace(/@sound(-\d+)?$/, '-sound');
      return [{ ...only, id: name }];
    }
    return out.children;
  }
  return [out];
}

/** A tree in format 1.0 written in 2.0, and what could not be carried over. */
export function migrateTree(tree: TsxTree): { tree: TsxTree; notes: string[] } {
  const ctx: Ctx = { notes: [], path: [] };
  const root = tree.root.map((r) => {
    const children = r.children.flatMap((c) => element(c, OPEN, { ...ctx, path: [] }));
    return { ...r, children: unique(children) };
  });
  return { tree: { ...tree, root }, notes: ctx.notes };
}

/** Siblings with one id each: a clock group's element taking its place keeps its id unless a sibling has it. */
function unique(els: TsxEl[]): TsxEl[] {
  const taken = new Set<string>();
  return els.map((e) => {
    const id = taken.has(e.id) ? freeId(e.id, taken) : e.id;
    taken.add(id);
    return { ...e, id, children: unique(e.children) };
  });
}

// The TSX format's 2.0 → 3.0 step (#2063): a `<Text>` without a `w` of its own stands by the edge its `align` names.
//
// In 2.0 such a text (one line or several, as wide as its widest) stood centred on its `x` whatever its `align`, which
// only laid its lines out within that width. In 3.0 `align="left"` puts its left edge at `x` and `"right"` its right
// edge, as point text does. So a text without `w` and without `anchorX` whose `align` is not `center`:
//
// - written as one line (a literal text with no line break) drops its `align`, which did nothing;
// - along a `path` keeps it: there `align` says where on the path it stands, and its `x` places nothing;
// - otherwise keeps it and is anchored at its own middle, `anchorX="50%"`, so its lines are laid out as before and the
//   whole stands where it stood. A share, not `size("<id>")`: an id says one size in a frame, while a copy of a
//   `<Repeat>`, a unit of a `<Units>` or a text of the same id in another group each has its own.
//
// The picture does not change: test/tsx-migrate3-frames.test.ts draws every case with 2.0's engine as written and
// with 3.0's once migrated. Pure.

/** A tree in format 2.0 written in 3.0, and what could not be carried over (nothing, so far). */
export function migrateTree3(tree: TsxTree): {
  tree: TsxTree;
  notes: string[];
} {
  const walk = (el: TsxEl): TsxEl => {
    const children = el.children.map(walk);
    const attrs = el.tag === 'Text' ? standing(el) : el.attrs;
    return attrs === el.attrs && children.every((c, i) => c === el.children[i]) ? el : { ...el, attrs, children };
  };
  return { tree: { ...tree, root: tree.root.map(walk) }, notes: [] };
}

/** A text's attributes written so it stands where 2.0 stood it. */
function standing(el: TsxEl): Record<string, string> {
  const { align, w, anchorX, text, path } = el.attrs;
  // along a path its align says where on the path it stands, as before
  if (align === undefined || w !== undefined || anchorX !== undefined || path !== undefined) return el.attrs;
  const said = valueOf(align);
  if (said.kind === 'text' && said.text === 'center') return el.attrs;
  const words = text === undefined ? undefined : valueOf(text);
  const oneLine = words?.kind === 'text' && !words.text.includes('\n');
  if (oneLine) {
    const { align: _, ...rest } = el.attrs;
    return rest;
  }
  return { ...el.attrs, anchorX: '"50%"' };
}
