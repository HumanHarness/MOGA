// The timeline's edits of a composition written in TSX (docs/decisions/gpu-engine.md, 1.0 item 1, step 4): elements
// moved along time, trimmed at either end, cut in two, and their keyframes moved, eased or taken out. An element's time
// is its `start` (seconds from its parent's start, 0 when not written) and `duration` (when not written, it runs to its
// parent's end); its keyframes' `at` count from its own start. So a move changes `start` alone and its keyframes go with
// it; a head trim moves `start`, and its keyframes and what it holds back by as much, so what is on screen stays at its
// time. A shape, a text or a picture has no time of its own: its time is a <Group id="<id>@time"> holding it alone, as
// engine/convert.ts writes it, made when it is first moved, trimmed or cut. Each edit is taken or refused with why, and a
// refused one changes nothing. Pure: ops/tsx-nodes.ts reads and writes the file.
import { canonValue, freeId, type TsxEl, type TsxTree } from './tsx-tree.ts';
import { isDiscrete, trackKind } from './tsx-inputs.ts';
import { findElement, setAttr, swapAt, type AttrWritten } from './tsx-attr.ts';
import { sourceOf, valueOf, type Stop } from './tsx-values.ts';
import type { Refusal } from './error-code.ts';

/** One timeline edit. Times are seconds on the composition's clock; `by` is signed seconds. */
export type TimeEdit =
  | { edit: 'move'; elements: string[]; by: number }
  | { edit: 'trim'; elements: string[]; edge: 'head' | 'tail'; by: number }
  | { edit: 'split'; element: string; at: number; id?: string }
  | { edit: 'keys'; element: string; attr: string; at: number[]; move?: number; remove?: boolean; ease?: string | number[] };

/** An element's window on the composition's clock, and where its parent's clock starts. */
export type Window = { start: number; end: number; parentStart: number };

const refuse = (r: string | Refusal): AttrWritten => ({ ok: false, ...(typeof r === 'string' ? { why: r } : r) });
/** Times are the same within half a frame at 120 fps. */
export const SAME = 1 / 240;
export const round = (t: number) => +t.toFixed(6);

/** A number written as one (`{1.5}`), undefined when not written, null when written another way. */
export function numberOf(el: TsxEl, attr: string): number | undefined | null {
  const src = el.attrs[attr];
  if (src === undefined) return undefined;
  const v = valueOf(src);
  return v.kind === 'number' ? v.n : null;
}

const fpsOf = (tree: TsxTree) => numberOf(tree.root[0]!, 'fps') ?? 30;

/** The window of the element at `path` (its ids from the root), or why it has none that can be worked out here. */
export function windowOf(tree: TsxTree, path: string[]): Window | { why: string } {
  let els = tree.root;
  let start = 0;
  let end = Infinity;
  let parentStart = 0;
  for (const [k, id] of path.entries()) {
    const el = els.find((e) => e.id === id)!;
    const s = numberOf(el, 'start');
    const d = numberOf(el, 'duration');
    if (s === null) return { why: `\`${id}\`'s start is not a number: change it in the file` };
    if (d === null) return { why: `\`${id}\`'s duration is not a number: change it in the file` };
    // the root is the composition: its duration is its length, it has no start
    if (k === 0) end = d ?? Infinity;
    else {
      parentStart = start;
      start += s ?? 0;
      if (d !== undefined) end = Math.min(end, start + d);
    }
    els = el.children;
  }
  return end === Infinity ? { why: 'the composition has no duration' } : { start, end, parentStart };
}

const num = (n: number) => `{${round(n)}}`;
// Keep cut times exact. Rounding a frame boundary up to six decimals can delay the cut by one frame.
const clipTime = (el: TsxEl, n: number) => (el.tag === 'Camera' ? `{${n}}` : num(n));

/** The element's keyframe lists, each shifted by `by` seconds (a head trim keeps them at their times). */
function shiftKeys(el: TsxEl, by: number): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const [k, src] of Object.entries(el.attrs)) {
    const v = valueOf(src);
    attrs[k] = v.kind === 'keys' ? canonValue(sourceOf({ ...v, stops: v.stops.map((s) => ({ ...s, at: round(s.at + by) })) })) : src;
  }
  return attrs;
}

/** The built-in elements with no `start` and `duration` of their own (engine/format/src/format.rs): their time is a
 * group's. A Group, a Layer, a Camera, a Null and an imported component have their own. */
const UNTIMED = new Set(
  'Rect Ellipse Polygon Star Path Morph Audio Repeat Image Video Html Shader Union Intersect Subtract Xor Text Row Column Grade Blur Glow Displace Emitter Solver Instances Shadow'.split(
    ' ',
  ),
);
export const hasTime = (el: TsxEl) => !UNTIMED.has(el.tag);

/** The group that holds an element alone for its time (`<id>@time`, or a copy of one cut in two), if it is in one. */
export const isClock = (el: TsxEl) => el.tag === 'Group' && el.children.length === 1 && el.id.startsWith(`${el.children[0]!.id}@time`);

/** The element's children each started `by` seconds later on its clock: when its own start moves by -`by`, what it holds
 * stays at its time. One with no time of its own has its keyframes moved instead. */
function shiftChildren(el: TsxEl, by: number): TsxEl[] {
  return el.children.map((c) => {
    if (!hasTime(c)) {
      const attrs = shiftKeys(c, by);
      // a video or a sound plays from its `start` on its parent's clock, `offset` seconds into its file: moved, or
      // when it would start before its parent does, shown from further in: as many source seconds further as it
      // plays in that time at its speed. One whose speed is keyed or whose time is remapped keeps a start before its
      // parent's, which the engine reads as it is (its source time is worked out from there), so nothing it shows
      // moves
      if (c.tag === 'Video' || c.tag === 'Audio') {
        const s = numberOf(c, 'start') ?? 0;
        const o = numberOf(c, 'offset') ?? 0;
        const written = numberOf(c, 'speed');
        const speed = c.attrs.time !== undefined || written === null ? null : (written ?? 1);
        if (typeof s !== 'number' || typeof o !== 'number') return { ...c, attrs };
        if (s + by >= -SAME || speed === null) attrs.start = num(s + by);
        else {
          if (c.attrs.start !== undefined) attrs.start = num(0);
          attrs.offset = num(o - (s + by) * speed);
        }
        if (attrs.start === '{0}' && c.attrs.start === undefined) delete attrs.start;
      }
      return { ...c, attrs };
    }
    const s = numberOf(c, 'start');
    return typeof s === 'number' || s === undefined ? { ...c, attrs: { ...c.attrs, start: num((s ?? 0) + by) } } : c;
  });
}

/** The tree with each element named that has no time of its own in a clock group (the one it is in, or a new one in
 * its place), and the names of what is timed: the clock groups' paths, and the others as given. */
export function clocked(tree: TsxTree, names: string[]): { tree: TsxTree; names: string[] } | { why: string } {
  const out: string[] = [];
  for (const n of names) {
    const f = findElement(tree, n);
    if ('why' in f) return f;
    if (hasTime(f.el)) {
      out.push(n);
      continue;
    }
    const parent = f.path.slice(0, -1);
    const up = parent.length > 1 ? findElement(tree, parent.join('/')) : null;
    if (up && !('why' in up) && isClock(up.el)) {
      out.push(parent.join('/'));
      continue;
    }
    const siblings = up && !('why' in up) ? up.el.children : tree.root[0]!.children;
    const id = freeId(`${f.el.id}@time`, new Set(siblings.map((c) => c.id)));
    const wrap = (list: TsxEl[]) => list.map((c) => (c.id === f.el.id ? { id, tag: 'Group', attrs: {}, children: [c] } : c));
    tree = { ...tree, root: swapAt(tree.root, parent, (p) => ({ ...p, children: wrap(p.children) })) };
    out.push([...parent, id].join('/'));
  }
  return { tree, names: out };
}

/** The ids found and their paths, or why one is not there. */
function found(tree: TsxTree, names: string[]): { path: string[]; el: TsxEl }[] | { why: string } {
  const out: { path: string[]; el: TsxEl }[] = [];
  for (const n of names) {
    const f = findElement(tree, n);
    if ('why' in f) return f;
    if (f.path.length < 2) return { why: 'the composition itself has no place on its own timeline' };
    if (!out.some((o) => o.path.join('/') === f.path.join('/'))) out.push(f);
  }
  return out;
}

function move(tree: TsxTree, e: Extract<TimeEdit, { edit: 'move' }>): AttrWritten {
  const els = found(tree, e.elements);
  if ('why' in els) return refuse(els);
  let root = tree.root;
  for (const { path, el } of els) {
    const w = windowOf(tree, path);
    if ('why' in w) return refuse(w);
    if (w.start + e.by < -SAME) return refuse(`\`${el.id}\` would start before the composition`);
    const start = w.start - w.parentStart + e.by;
    root = swapAt(root, path, (x) => ({ ...x, attrs: { ...x.attrs, start: clipTime(el, start) } }));
  }
  return { ok: true, tree: { ...tree, root } };
}

function trim(tree: TsxTree, e: Extract<TimeEdit, { edit: 'trim' }>): AttrWritten {
  const els = found(tree, e.elements);
  if ('why' in els) return refuse(els);
  const frame = 1 / fpsOf(tree);
  let root = tree.root;
  for (const { path, el } of els) {
    const w = windowOf(tree, path);
    if ('why' in w) return refuse(w);
    const [start, end] = e.edge === 'head' ? [w.start + e.by, w.end] : [w.start, w.end + e.by];
    if (end - start < frame - SAME) return refuse(`\`${el.id}\` would last less than a frame`);
    if (start < -SAME) return refuse(`\`${el.id}\` would start before the composition`);
    root = swapAt(root, path, (x) => {
      if (e.edge === 'tail') return { ...x, attrs: { ...x.attrs, duration: clipTime(el, end - start) } };
      // a head trim: what was on screen stays at its time; a clip shows from further in
      const attrs = shiftKeys(x, -e.by);
      const from = numberOf(x, 'in');
      if (typeof from === 'number') attrs.in = num(from + e.by);
      attrs.start = clipTime(el, start - w.parentStart);
      if (x.attrs.duration !== undefined) attrs.duration = clipTime(el, end - start);
      return { ...x, attrs, children: shiftChildren(x, -e.by) };
    });
  }
  return { ok: true, tree: { ...tree, root } };
}

function split(tree: TsxTree, e: Extract<TimeEdit, { edit: 'split' }>): AttrWritten {
  const f = found(tree, [e.element]);
  if ('why' in f) return refuse(f);
  const { path, el } = f[0]!;
  const w = windowOf(tree, path);
  if ('why' in w) return refuse(w);
  const frame = 1 / fpsOf(tree);
  if (e.at - w.start < frame - SAME || w.end - e.at < frame - SAME) return refuse(`a cut is inside \`${el.id}\`, at least a frame from either end`);
  const parent = path.slice(0, -1);
  const siblings = parent.length ? findElement(tree, parent.join('/')) : null;
  const taken = new Set((siblings && !('why' in siblings) ? siblings.el.children : tree.root).map((c) => c.id));
  // a clock group's copy holds a copy of its element under a name of its own, so each is found by its id alone
  const inner = isClock(el) ? el.children[0]! : null;
  const names = new Set([...taken].map((t) => t.replace(/@time(-\d+)?$/, '')));
  const copy = inner ? (e.id ?? freeId(inner.id, names)) : '';
  const id = inner ? `${copy}@time` : (e.id ?? freeId(el.id, taken));
  if (taken.has(id)) return refuse(`\`${id}\` is taken`);
  const cut = e.at - w.start;
  const head: TsxEl = { ...el, attrs: { ...el.attrs, duration: clipTime(el, cut) } };
  const tailAttrs = shiftKeys(el, -cut);
  tailAttrs.start = clipTime(el, e.at - w.parentStart);
  if (el.attrs.duration !== undefined) tailAttrs.duration = clipTime(el, w.end - e.at);
  const from = numberOf(el, 'in');
  if (typeof from === 'number') tailAttrs.in = num(from + cut);
  // its children keep their ids: they are told apart by their path (core/tsx-attr.ts findElement)
  const moved = shiftChildren(el, -cut);
  const tail: TsxEl = { ...el, id, attrs: tailAttrs, children: inner ? [{ ...moved[0]!, id: copy }] : moved };
  const place = (list: TsxEl[]) => list.flatMap((c) => (c.id === el.id ? [head, tail] : [c]));
  const root = parent.length ? swapAt(tree.root, parent, (p) => ({ ...p, children: place(p.children) })) : place(tree.root);
  return { ok: true, tree: { ...tree, root } };
}

function keys(tree: TsxTree, e: Extract<TimeEdit, { edit: 'keys' }>): AttrWritten {
  const f = findElement(tree, e.element);
  if ('why' in f) return refuse(f);
  const src = f.el.attrs[e.attr];
  const v = src === undefined ? null : valueOf(src);
  if (!v || v.kind !== 'keys') return refuse(`\`${f.path.join('/')}\`'s ${e.attr} has no keyframes`);
  const discrete = isDiscrete(trackKind(tree, f.el, e.attr, src!) ?? '');
  if (discrete && e.ease !== undefined && e.ease !== 'hold') return refuse('a discrete track holds its value');
  const picked = (s: Stop) => e.at.some((t) => Math.abs(s.at - t) < SAME);
  const missing = e.at.find((t) => !v.stops.some((s) => Math.abs(s.at - t) < SAME));
  if (missing !== undefined) return refuse(`${e.attr} has no keyframe at ${missing}s`);
  const asks = [e.move !== undefined, e.remove === true, e.ease !== undefined].filter(Boolean).length;
  if (asks !== 1) return refuse('a keyframe edit moves, removes or eases them: one of move, remove and ease');
  let stops: Stop[];
  if (e.remove) {
    stops = v.stops.filter((s) => !picked(s));
    if (!stops.length && !v.numeric && v.stops.length === 1) {
      const value = v.stops[0]!.value;
      return setAttr(tree, e.element, e.attr, typeof value === 'boolean' ? sourceOf({ kind: 'switch', on: value }) : JSON.stringify(value));
    }
    if (!stops.length) return refuse(`${e.attr} keeps at least one keyframe: set it to one value instead`);
  } else if (e.move !== undefined) {
    const by = e.move;
    stops = v.stops.map((s) => (picked(s) ? { ...s, at: v.numeric ? round(s.at + by) : s.at + by } : s));
    if (stops.some((s) => s.at < -SAME)) return refuse('a keyframe would go before the element starts');
    const times = stops.map((s) => s.at).sort((a, b) => a - b);
    if (times.some((t, k) => k > 0 && t - times[k - 1]! < SAME)) return refuse('two keyframes would be at the same time');
    stops.sort((a, b) => a.at - b.at);
  } else {
    const ease = e.ease!;
    if (Array.isArray(ease) ? ease.length !== 4 || ease.some((n) => !Number.isFinite(n)) : !ease) return refuse('an ease is a name or [x1, y1, x2, y2]');
    stops = v.stops.map((s) => (picked(s) ? { ...s, ease } : s));
  }
  return {
    ok: true,
    tree: { ...tree, root: swapAt(tree.root, f.path, (x) => ({ ...x, attrs: { ...x.attrs, [e.attr]: canonValue(sourceOf({ ...v, stops })) } })) },
  };
}

/** The tree with one timeline edit made, or why it cannot be. */
export function timeEdit(tree: TsxTree, e: TimeEdit): AttrWritten {
  if (e.edit === 'move' || e.edit === 'trim' || e.edit === 'split') {
    const c = clocked(tree, e.edit === 'split' ? [e.element] : e.elements);
    if ('why' in c) return refuse(c);
    tree = c.tree;
    e = e.edit === 'split' ? { ...e, element: c.names[0]! } : { ...e, elements: c.names };
  }
  switch (e.edit) {
    case 'move':
      return move(tree, e);
    case 'trim':
      return trim(tree, e);
    case 'split':
      return split(tree, e);
    case 'keys':
      return keys(tree, e);
  }
}
