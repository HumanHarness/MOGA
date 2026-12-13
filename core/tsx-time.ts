// The timeline's edits of a composition written in TSX (docs/decisions/gpu-engine.md, 1.0 item 1, step 4): elements
// moved along time, trimmed at either end, cut in two, and their keyframes moved, eased or taken out. An element's time
// is its `start` (seconds from its parent's start, 0 when not written) and `duration` (when not written, it runs to its
// parent's end); its keyframes' `at` count from its own start. So a move changes `start` alone and its keyframes go with
// it; a head trim moves `start`, and its keyframes and what it holds back by as much, so what is on screen stays at its
// time. Each edit is taken or refused with why, and a refused one changes nothing. Pure: ops/tsx-nodes.ts reads and writes the file.
import { freeId, type TsxEl, type TsxTree } from './tsx-tree.ts';
import { findElement, swapAt, type AttrWritten } from './tsx-attr.ts';
import { sourceOf, valueOf, type Stop } from './tsx-values.ts';

/** One timeline edit. Times are seconds on the composition's clock; `by` is signed seconds. */
export type TimeEdit =
  | { edit: 'move'; elements: string[]; by: number }
  | { edit: 'trim'; elements: string[]; edge: 'head' | 'tail'; by: number }
  | { edit: 'split'; element: string; at: number; id?: string }
  | { edit: 'keys'; element: string; attr: string; at: number[]; move?: number; remove?: boolean; ease?: string | number[] };

/** An element's window on the composition's clock, and where its parent's clock starts. */
export type Window = { start: number; end: number; parentStart: number };

const refuse = (why: string): AttrWritten => ({ ok: false, why });
/** Times are the same within half a frame at 120 fps. */
const SAME = 1 / 240;
const round = (t: number) => +t.toFixed(6);

/** A number written as one (`{1.5}`), undefined when not written, null when written another way. */
function numberOf(el: TsxEl, attr: string): number | undefined | null {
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

/** The element's keyframe lists, each shifted by `by` seconds (a head trim keeps them at their times). */
function shiftKeys(el: TsxEl, by: number): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const [k, src] of Object.entries(el.attrs)) {
    const v = valueOf(src);
    attrs[k] = v.kind === 'keys' ? sourceOf({ ...v, stops: v.stops.map((s) => ({ ...s, at: round(s.at + by) })) }) : src;
  }
  return attrs;
}

/** The element's children each started `by` seconds later on its clock: when its own start moves by -`by`, what it holds
 * stays at its time. */
function shiftChildren(el: TsxEl, by: number): TsxEl[] {
  return el.children.map((c) => {
    const s = numberOf(c, 'start');
    return typeof s === 'number' || s === undefined ? { ...c, attrs: { ...c.attrs, start: num((s ?? 0) + by) } } : c;
  });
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
  if ('why' in els) return refuse(els.why);
  let root = tree.root;
  for (const { path, el } of els) {
    const w = windowOf(tree, path);
    if ('why' in w) return refuse(w.why);
    if (w.start + e.by < -SAME) return refuse(`\`${el.id}\` would start before the composition`);
    const start = w.start - w.parentStart + e.by;
    root = swapAt(root, path, (x) => ({ ...x, attrs: { ...x.attrs, start: num(start) } }));
  }
  return { ok: true, tree: { ...tree, root } };
}

function trim(tree: TsxTree, e: Extract<TimeEdit, { edit: 'trim' }>): AttrWritten {
  const els = found(tree, e.elements);
  if ('why' in els) return refuse(els.why);
  const frame = 1 / fpsOf(tree);
  let root = tree.root;
  for (const { path, el } of els) {
    const w = windowOf(tree, path);
    if ('why' in w) return refuse(w.why);
    const [start, end] = e.edge === 'head' ? [w.start + e.by, w.end] : [w.start, w.end + e.by];
    if (end - start < frame - SAME) return refuse(`\`${el.id}\` would last less than a frame`);
    if (start < -SAME) return refuse(`\`${el.id}\` would start before the composition`);
    root = swapAt(root, path, (x) => {
      if (e.edge === 'tail') return { ...x, attrs: { ...x.attrs, duration: num(end - start) } };
      // a head trim: what was on screen stays at its time; a clip shows from further in
      const attrs = shiftKeys(x, -e.by);
      const from = numberOf(x, 'in');
      if (typeof from === 'number') attrs.in = num(from + e.by);
      attrs.start = num(start - w.parentStart);
      if (x.attrs.duration !== undefined) attrs.duration = num(end - start);
      return { ...x, attrs, children: shiftChildren(x, -e.by) };
    });
  }
  return { ok: true, tree: { ...tree, root } };
}

function split(tree: TsxTree, e: Extract<TimeEdit, { edit: 'split' }>): AttrWritten {
  const f = found(tree, [e.element]);
  if ('why' in f) return refuse(f.why);
  const { path, el } = f[0]!;
  const w = windowOf(tree, path);
  if ('why' in w) return refuse(w.why);
  const frame = 1 / fpsOf(tree);
  if (e.at - w.start < frame - SAME || w.end - e.at < frame - SAME) return refuse(`a cut is inside \`${el.id}\`, at least a frame from either end`);
  const parent = path.slice(0, -1);
  const siblings = parent.length ? findElement(tree, parent.join('/')) : null;
  const taken = new Set((siblings && !('why' in siblings) ? siblings.el.children : tree.root).map((c) => c.id));
  const id = e.id ?? freeId(el.id, taken);
  if (taken.has(id)) return refuse(`\`${id}\` is taken`);
  const cut = e.at - w.start;
  const head: TsxEl = { ...el, attrs: { ...el.attrs, duration: num(cut) } };
  const tailAttrs = shiftKeys(el, -cut);
  tailAttrs.start = num(e.at - w.parentStart);
  if (el.attrs.duration !== undefined) tailAttrs.duration = num(w.end - e.at);
  const from = numberOf(el, 'in');
  if (typeof from === 'number') tailAttrs.in = num(from + cut);
  // its children keep their ids: they are told apart by their path (core/tsx-attr.ts findElement)
  const tail: TsxEl = { ...el, id, attrs: tailAttrs, children: shiftChildren(el, -cut) };
  const place = (list: TsxEl[]) => list.flatMap((c) => (c.id === el.id ? [head, tail] : [c]));
  const root = parent.length ? swapAt(tree.root, parent, (p) => ({ ...p, children: place(p.children) })) : place(tree.root);
  return { ok: true, tree: { ...tree, root } };
}

function keys(tree: TsxTree, e: Extract<TimeEdit, { edit: 'keys' }>): AttrWritten {
  const f = findElement(tree, e.element);
  if ('why' in f) return refuse(f.why);
  const src = f.el.attrs[e.attr];
  const v = src === undefined ? null : valueOf(src);
  if (!v || v.kind !== 'keys') return refuse(`\`${f.path.join('/')}\`'s ${e.attr} has no keyframes`);
  const picked = (s: Stop) => e.at.some((t) => Math.abs(s.at - t) < SAME);
  const missing = e.at.find((t) => !v.stops.some((s) => Math.abs(s.at - t) < SAME));
  if (missing !== undefined) return refuse(`${e.attr} has no keyframe at ${missing}s`);
  const asks = [e.move !== undefined, e.remove === true, e.ease !== undefined].filter(Boolean).length;
  if (asks !== 1) return refuse('a keyframe edit moves, removes or eases them: one of move, remove and ease');
  let stops: Stop[];
  if (e.remove) {
    stops = v.stops.filter((s) => !picked(s));
    if (!stops.length) return refuse(`${e.attr} keeps at least one keyframe: set it to one value instead`);
  } else if (e.move !== undefined) {
    const by = e.move;
    stops = v.stops.map((s) => (picked(s) ? { ...s, at: round(s.at + by) } : s));
    if (stops.some((s) => s.at < -SAME)) return refuse('a keyframe would go before the element starts');
    const times = stops.map((s) => s.at).sort((a, b) => a - b);
    if (times.some((t, k) => k > 0 && t - times[k - 1]! < SAME)) return refuse('two keyframes would be at the same time');
    stops.sort((a, b) => a.at - b.at);
  } else {
    const ease = e.ease!;
    if (Array.isArray(ease) ? ease.length !== 4 || ease.some((n) => !Number.isFinite(n)) : !ease) return refuse('an ease is a name or [x1, y1, x2, y2]');
    stops = v.stops.map((s) => (picked(s) ? { ...s, ease } : s));
  }
  return { ok: true, tree: { ...tree, root: swapAt(tree.root, f.path, (x) => ({ ...x, attrs: { ...x.attrs, [e.attr]: sourceOf({ ...v, stops }) } })) } };
}

/** The tree with one timeline edit made, or why it cannot be. */
export function timeEdit(tree: TsxTree, e: TimeEdit): AttrWritten {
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
