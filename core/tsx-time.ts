// The timeline's edits of a composition written in TSX (docs/decisions/gpu-engine.md, 1.0 item 1, step 4): elements
// moved along time, trimmed at either end, cut in two, and their keyframes moved, eased or taken out. Every layer has a
// time of its own (tsx-format.md, format 2.0): its `start` (seconds from its parent's start, 0 when not written) and
// `duration` (when not written, it runs to its parent's end); its keyframes' `at` count from its own start. So a move
// changes `start` alone and its keyframes go with it; a head trim moves `start`, and its keyframes and what it holds
// back by as much, so what is on screen stays at its time. A layer's node has no time of its own: its layer's. Each
// edit is taken or refused with why, and a refused one changes nothing. Pure: ops/tsx-nodes.ts reads and writes the
// file.
import { canonValue, freeId, type TsxEl, type TsxTree } from './tsx-tree.ts';
import { isDiscrete, trackKind } from './tsx-inputs.ts';
import { checkKeyStops, keyDomain, shiftKeyStops } from './keyframe-domain.ts';
import { findElement, setAttr, swapAt, type AttrWritten } from './tsx-attr.ts';
import { sourceOf, textSource, valueAt, valueOf, type Stop } from './tsx-values.ts';
import { shiftSource, splitMotion } from './tsx-split.ts';
import { inlineShared, resolvedSource } from './tsx-shared.ts';
import type { Refusal } from './error-code.ts';

/** One timeline edit. Times are seconds on the composition's clock; `by` is signed seconds. */
export type TimeEdit =
  | { edit: 'move'; elements: string[]; by: number }
  | { edit: 'trim'; elements: string[]; edge: 'head' | 'tail'; by: number }
  | { edit: 'split'; element: string; at: number; id?: string }
  | { edit: 'keys'; element: string; attr: string; at: number[]; move?: number; copy?: boolean; remove?: boolean; ease?: string | number[] };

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

/** The window of the element at `path` (its ids from the root), or why it has none that can be worked out here.
 * endless: a file with no length of its own (a component) is as long as it is let be. */
export function windowOf(tree: TsxTree, path: string[], endless = false): Window | Refusal {
  let els = tree.root;
  let start = 0;
  let end = Infinity;
  let parentStart = 0;
  let el = tree.root[0]!;
  for (const [k, id] of path.entries()) {
    el = els.find((e) => e.id === id)!;
    const s = numberOf(el, 'start');
    const d = numberOf(el, 'duration');
    if (s === null) return { code: 'timeline/time_written', args: { id }, why: `\`${id}\`'s start is not a number: change it in the file` };
    if (d === null) return { code: 'timeline/time_written', args: { id }, why: `\`${id}\`'s duration is not a number: change it in the file` };
    // the root is the composition: its duration is its length, it has no start
    if (k === 0) end = d ?? Infinity;
    else {
      parentStart = start;
      start += s ?? 0;
      if (d !== undefined) end = Math.min(end, start + d);
    }
    els = el.children;
  }
  if (end === Infinity && !endless) return { code: 'timeline/time_written', args: { id: tree.root[0]!.id }, why: 'the composition has no duration' };
  // a folder (a group with no time of its own) spans what it holds, from the first to start to the last to end
  const folder = path.length > 1 && isFolder(el) ? spanOf(el.children, start, end) : null;
  return folder ? { start: folder[0], end: folder[1], parentStart } : { start, end, parentStart };
}

/** What plays at no time of its own in a folder's span: what is never drawn, and a trim (its start is a share). */
const UNSPANNED = new Set(['Note', 'Section', 'Marker', 'Trim']);

/** Whether an element has no time of its own: a folder of the layers it holds, as a group with none is and a track of a
 * track composition always is. */
export const isFolder = (el: TsxEl) => el.tag === 'Track' || (el.tag === 'Group' && el.attrs.start === undefined && el.attrs.duration === undefined);

/** The span of these elements on a clock whose time 0 is `at` and that runs at `rate`, inside one that ends at `end`:
 * each from its own start for its duration, a folder for what it holds. Null when they are none or one's time is not a
 * number. */
export function spanOf(els: TsxEl[], at: number, end: number, rate = 1): [number, number] | null {
  let lo = Infinity,
    hi = -Infinity;
  for (const el of els) {
    if (UNSPANNED.has(el.tag)) continue;
    let span: [number, number] | null;
    if (isFolder(el) && el.children.length) span = spanOf(el.children, at, end, rate);
    else {
      const s = numberOf(el, 'start');
      const d = numberOf(el, 'duration');
      if (s === null || d === null) return null;
      const from = at + (s ?? 0) / rate;
      span = [from, Math.min(end, d !== undefined ? from + d / rate : end)];
    }
    if (!span) return null;
    lo = Math.min(lo, span[0]);
    hi = Math.max(hi, span[1]);
  }
  return lo < hi ? [lo, hi] : null;
}

const num = (n: number) => `{${round(n)}}`;
// Keep cut times exact. Rounding a frame boundary up to six decimals can delay the cut by one frame.
const clipTime = (el: TsxEl, n: number) => (el.tag === 'Camera' ? `{${n}}` : num(n));

/** The element's keyframe lists, each shifted by `by` seconds (a head trim keeps them at their times). */
export function shiftKeys(el: TsxEl, by: number): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const [k, src] of Object.entries(el.attrs)) {
    const v = valueOf(src);
    attrs[k] =
      v.kind === 'keys' && keyDomain(el.tag, k).shiftsWithClock ? canonValue(sourceOf({ ...v, stops: shiftKeyStops(el.tag, k, v.stops, by, round) })) : src;
  }
  return attrs;
}

/** A folder's own attributes with its keyframes `by` seconds later. Keys it names from the file's shared values become
 * its own, as other elements keep them at their times; a shared value that is not shifted stays shared. */
function folderKeys(tree: TsxTree, el: TsxEl, by: number): Record<string, string> {
  const own = inlineShared(tree, { ...el, children: [] });
  const shifted = shiftKeys(own, by);
  return Object.fromEntries(Object.entries(el.attrs).map(([k, src]) => [k, shifted[k] === own.attrs[k] ? src : shifted[k]!]));
}

/** Whether an element has a time of its own: every layer does; a trim's `start` is a share of its path, and a shader's
 * step is on its shader's clock. A layer's node has its layer's (see `found`). */
export const hasTime = (el: TsxEl) => el.tag !== 'Trim' && el.tag !== 'Step';

/** What plays from further into its source when its head is trimmed: `offset` seconds in, at its `speed`. A placed
 * composition or component does too: what it holds is not this file's to move. */
const playsIn = (el: TsxEl) => ['Video', 'Audio', 'Html'].includes(el.tag) || (/^[A-Z]/.test(el.tag) && !BUILT_IN.has(el.tag));
const BUILT_IN = new Set(
  'Composition Rect Ellipse Polygon Star Path Morph Camera Null Audio Repeat Units Outline Trim Image Shader Noise Step Video Html Union Intersect Subtract Xor Text Group Layer Row Column Grade Blur Glow Displace Emitter Solver Instances Shadow Draw Output Note Section Marker'.split(
    ' ',
  ),
);

/** The source seconds a clip plays in the first `by` seconds of its own time: its speed integrated (as engine/format
 * `Node::own_time` does), exactly where it is constant or ramps straight or holds. Null when it ramps on a curve there,
 * or its speed is written another way. */
function ran(el: TsxEl, by: number): number | null {
  if (el.tag === 'Html' || el.attrs.speed === undefined) return by;
  const v = valueOf(el.attrs.speed);
  if (v.kind === 'number') return by * v.n;
  if (v.kind !== 'keys' || !v.stops.every((s) => typeof s.value === 'number')) return null;
  const stops = [...v.stops].sort((a, b) => a.at - b.at);
  // a head drawn out earlier plays back from its start
  const [t0, t1, sign] = by < 0 ? [by, 0, -1] : [0, by, 1];
  let sum = 0;
  // before the first key and after the last, the value there
  const first = stops[0]!;
  const last = stops[stops.length - 1]!;
  if (first.at > t0) sum += (first.value as number) * Math.max(0, Math.min(t1, first.at) - t0);
  if (last.at < t1) sum += (last.value as number) * (t1 - Math.max(t0, last.at));
  for (let j = 1; j < stops.length; j++) {
    const [a, b] = [stops[j - 1]!, stops[j]!];
    const [x, y] = [Math.max(t0, a.at), Math.min(t1, b.at)];
    if (y <= x) continue;
    if (b.ease === 'hold') sum += (a.value as number) * (y - x);
    else if (b.ease === undefined || b.ease === 'linear') sum += ((y - x) * (valueAt(stops, x) + valueAt(stops, y))) / 2;
    else return null;
  }
  return sign * sum;
}

/** `el` shown `by` seconds further into what it plays, where it plays something in: its `offset` on by what it plays in
 * that time (a time remap keeps it: its keys move with it). Why not, when its speed ramps on a curve there. */
export function playedIn(el: TsxEl, attrs: Record<string, string>, by: number): Record<string, string> | Refusal {
  if (!playsIn(el) || el.attrs.time !== undefined || by === 0) return attrs;
  const o = numberOf(el, 'offset') ?? 0;
  const r = ran(el, by);
  if (typeof o !== 'number') return attrs;
  if (r === null)
    return {
      code: 'timeline/speed_ramp',
      args: { id: el.id },
      why: `\`${el.id}\`'s speed ramps on a curve where it is cut: put a key there, or make that ramp linear`,
    };
  return { ...attrs, offset: num(o + r) };
}

/** The element's children each started `by` seconds later on its clock: when its own start moves by -`by`, what it
 * holds stays at its time. A layer's nodes, and what has no start written, have their keyframes moved instead. */
function shiftChildren(el: TsxEl, by: number, onSharedClock?: (child: TsxEl, attrs: Record<string, string>) => void): TsxEl[] {
  if (playsIn(el) && el.tag !== 'Video' && el.tag !== 'Audio' && el.tag !== 'Html') return el.children;
  // a remapped time says the second its children play at, and its keys move with it: they stay where they are on it
  if (el.attrs.time !== undefined) return el.children;
  return el.children.map((c) => {
    const s = numberOf(c, 'start');
    if (el.tag === 'Layer' || (s === undefined && c.attrs.duration === undefined && !playsIn(c))) {
      const attrs = shiftKeys(c, by);
      onSharedClock?.(c, attrs);
      return { ...c, attrs, children: shiftChildren(c, by, onSharedClock) };
    }
    if (typeof s !== 'number' && s !== undefined) return c;
    // a clip or a sound that would start before its parent does is shown from further in
    // a clip or a sound that would start before its parent does is shown from further in; one whose speed ramps on a
    // curve there keeps its start before its parent's, which clips it, and the engine integrates its speed from there
    if (playsIn(c) && (s ?? 0) + by < -SAME) {
      const attrs = playedIn(c, { ...c.attrs, start: num(0) }, -((s ?? 0) + by));
      if (!('why' in attrs)) return { ...c, attrs };
    }
    return { ...c, attrs: { ...c.attrs, start: num((s ?? 0) + by) } };
  });
}

/** The ids found and their paths, or why one is not there. */
function found(tree: TsxTree, names: string[]): { path: string[]; el: TsxEl }[] | Refusal {
  const out: { path: string[]; el: TsxEl }[] = [];
  for (const n of names) {
    const f = findElement(tree, n);
    if ('why' in f) return f;
    if (f.path.length < 2) return { code: 'timeline/no_time', args: { id: f.el.id }, why: 'the composition itself has no place on its own timeline' };
    const up = f.path.length > 2 ? findElement(tree, f.path.slice(0, -1).join('/')) : null;
    if (up && !('why' in up) && up.el.tag === 'Layer')
      return { code: 'timeline/no_time', args: { id: f.el.id }, why: `\`${f.el.id}\` is a node of \`${up.el.id}\` and has its time: move or trim the layer` };
    if (!hasTime(f.el)) return { code: 'timeline/no_time', args: { id: f.el.id }, why: `\`${f.el.id}\` has no time of its own` };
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
    if (w.start + e.by < -SAME) return refuse({ code: 'timeline/before_zero', args: { id: el.id }, why: `\`${el.id}\` would start before the composition` });
    // a folder's window is what it holds, not a clock of its own: what it holds and its own keyframes, which are on its
    // parent's clock, move, and it stays a folder
    if (path.length > 1 && isFolder(el)) {
      const held = movedIn(tree, el.children, e.by);
      if ('why' in held) return refuse(held);
      root = swapAt(root, path, (x) => ({ ...x, attrs: folderKeys(tree, x, e.by), children: held }));
      continue;
    }
    const start = w.start - w.parentStart + e.by;
    root = swapAt(root, path, (x) => ({ ...x, attrs: { ...x.attrs, start: clipTime(el, start) } }));
  }
  return { ok: true, tree: { ...tree, root } };
}

/** What a folder holds, each `by` seconds later on its clock: a folder in it, its own keyframes (on that clock too) and
 * what it holds; what plays at no time of its own stays. Why not, when one's start is not a number. */
function movedIn(tree: TsxTree, els: TsxEl[], by: number): TsxEl[] | Refusal {
  const out: TsxEl[] = [];
  for (const c of els) {
    if (UNSPANNED.has(c.tag)) out.push(c);
    else if (isFolder(c)) {
      const held = movedIn(tree, c.children, by);
      if ('why' in held) return held;
      out.push({ ...c, attrs: folderKeys(tree, c, by), children: held });
    } else {
      const s = numberOf(c, 'start');
      if (s === null) return { code: 'timeline/time_written', args: { id: c.id }, why: `\`${c.id}\`'s start is not a number: change it in the file` };
      out.push({ ...c, attrs: { ...c.attrs, start: clipTime(c, (s ?? 0) + by) } });
    }
  }
  return out;
}

/** Where an element ends by its own duration, not its window's: a clip that runs past its composition's (or group's) end
 * keeps what it runs past when it is trimmed or cut, rather than losing it. */
function ownEnd(el: TsxEl, w: Window): number {
  const d = numberOf(el, 'duration');
  return d === null || d === undefined ? w.end : w.start + d;
}

function trim(tree: TsxTree, e: Extract<TimeEdit, { edit: 'trim' }>): AttrWritten {
  const els = found(tree, e.elements);
  if ('why' in els) return refuse(els);
  const frame = 1 / fpsOf(tree);
  let root = tree.root;
  for (const { path, el } of els) {
    const w = windowOf(tree, path);
    if ('why' in w) return refuse(w);
    const [start, end] = e.edge === 'head' ? [w.start + e.by, ownEnd(el, w)] : [w.start, ownEnd(el, w) + e.by];
    if (end - start < frame - SAME) return refuse({ code: 'timeline/too_short', args: { id: el.id }, why: `\`${el.id}\` would last less than a frame` });
    if (start < -SAME) return refuse({ code: 'timeline/before_zero', args: { id: el.id }, why: `\`${el.id}\` would start before the composition` });
    // a head trim: what was on screen stays at its time; a clip shows from further in. Keys it shares from a file's
    // const are its own from now on, moved with the rest
    const own = e.edge === 'head' ? inlineShared(tree, el) : el;
    const attrs = e.edge === 'head' ? playedIn(own, shiftKeys(own, -e.by), e.by) : null;
    if (attrs && 'why' in attrs) return refuse(attrs as Refusal);
    root = swapAt(root, path, (x) => {
      if (!attrs) return { ...x, attrs: { ...x.attrs, duration: clipTime(el, end - start) } };
      attrs.start = clipTime(el, start - w.parentStart);
      if (x.attrs.duration !== undefined) attrs.duration = clipTime(el, end - start);
      return { ...x, attrs, children: shiftChildren(inlineShared(tree, x), -e.by) };
    });
  }
  return { ok: true, tree: { ...tree, root } };
}

export const isTrackTree = (tree: TsxTree): boolean => {
  const src = tree.root[0]?.attrs.timeline;
  if (src === undefined) return false;
  const v = valueOf(src);
  return v.kind === 'text' && v.text === 'tracks';
};

function split(tree: TsxTree, e: Extract<TimeEdit, { edit: 'split' }>): AttrWritten {
  const f = found(tree, [e.element]);
  if ('why' in f) return refuse(f);
  const { path, el } = f[0]!;
  const w = windowOf(tree, path);
  if ('why' in w) return refuse(w);
  const frame = 1 / fpsOf(tree);
  const end = ownEnd(el, w);
  if (e.at - w.start < frame - SAME || end - e.at < frame - SAME)
    return refuse({ code: 'timeline/cut_outside', args: { id: el.id }, why: `a cut is inside \`${el.id}\`, at least a frame from either end` });
  const parent = path.slice(0, -1);
  const siblings = parent.length ? findElement(tree, parent.join('/')) : null;
  const taken = new Set((siblings && !('why' in siblings) ? siblings.el.children : tree.root).map((c) => c.id));
  const id = e.id ?? freeId(el.id, taken);
  if (taken.has(id)) return refuse({ code: 'element/taken', args: { id }, why: `\`${id}\` is taken` });
  const cut = e.at - w.start;
  // Track edits retain the handles beyond each edge for later trims. A layer splits its own animation and its nodes'.
  const layer = !isTrackTree(tree);
  const time = (n: number) => (layer ? `{${n}}` : clipTime(el, n));
  const nodes = layer && el.tag !== 'Group' && el.attrs.time === undefined;
  // The second part plays from the cut, so it owns its keys: a file's shared value it names is written out in it first
  // (the first part starts where the element did and keeps the name).
  const own = inlineShared(tree, el);
  const cutOf = (x: TsxEl) => (layer ? splitMotion(x, cut, nodes) : ([x, { ...x, attrs: shiftKeys(x, -cut) }] as const));
  const parts = cutOf(el);
  if ('why' in parts) return refuse({ code: 'timeline/time_written', args: { id: el.id }, why: parts.why });
  const tailParts = own === el ? parts : cutOf(own);
  if ('why' in tailParts) return refuse({ code: 'timeline/time_written', args: { id: el.id }, why: tailParts.why });
  const [first] = parts;
  const [, second] = tailParts;
  const head: TsxEl = { ...first, attrs: { ...first.attrs, duration: time(cut) } };
  const tailAttrs = playedIn(own, second.attrs, cut);
  if ('why' in tailAttrs) return refuse(tailAttrs as Refusal);
  tailAttrs.start = time(e.at - w.parentStart);
  if (el.attrs.duration !== undefined) tailAttrs.duration = time(end - e.at);
  // its children keep their ids: they are told apart by their path (core/tsx-attr.ts findElement)
  // Untimed children of a group also read its clock. A timed child's start already moved instead.
  let failure: { why: string } | undefined;
  const retime = (child: TsxEl, attrs: Record<string, string>) => {
    for (const [name, src] of Object.entries(child.attrs)) if (valueOf(src).kind === 'source') failure ??= shiftSource(attrs, child.id, name, src, cut);
  };
  const children = nodes ? second.children : shiftChildren(own, -cut, layer ? retime : undefined);
  if (failure) return refuse({ code: 'timeline/time_written', args: { id: el.id }, why: failure.why });
  const tail: TsxEl = { ...own, id, attrs: tailAttrs, children };
  const place = (list: TsxEl[]) => list.flatMap((c) => (c.id === el.id ? [head, tail] : [c]));
  const root = parent.length ? swapAt(tree.root, parent, (p) => ({ ...p, children: place(p.children) })) : place(tree.root);
  return { ok: true, tree: { ...tree, root } };
}

function keys(tree: TsxTree, e: Extract<TimeEdit, { edit: 'keys' }>): AttrWritten {
  const f = findElement(tree, e.element);
  if ('why' in f) return refuse(f);
  const src = resolvedSource(tree, f.el.attrs[e.attr]);
  const v = src === undefined ? null : valueOf(src);
  if (!v || v.kind !== 'keys') return refuse({ code: 'key/missing', args: { attr: e.attr }, why: `\`${f.path.join('/')}\`'s ${e.attr} has no keyframes` });
  const discrete = isDiscrete(trackKind(tree, f.el, e.attr, src!) ?? '');
  if (discrete && e.ease !== undefined && e.ease !== 'hold') return refuse({ code: 'key/discrete_ease', args: {}, why: 'a discrete track holds its value' });
  const fps = fpsOf(tree);
  const matches = (s: Stop, t: number) => (e.remove ? Math.round(s.at * fps) === Math.round(t * fps) : Math.abs(s.at - t) < SAME);
  const picked = (s: Stop) => e.at.some((t) => matches(s, t));
  const missing = e.at.find((t) => !v.stops.some((s) => matches(s, t)));
  if (missing !== undefined) return refuse({ code: 'key/missing', args: { attr: e.attr }, why: `${e.attr} has no keyframe at ${missing}s` });
  const asks = [e.move !== undefined, e.remove === true, e.ease !== undefined].filter(Boolean).length;
  if (asks !== 1) return refuse({ code: 'input/invalid', args: {}, why: 'a keyframe edit moves, removes or eases them: one of move, remove and ease' });
  let stops: Stop[];
  if (e.remove) {
    let children = tree.root;
    for (const id of f.path) {
      const el = children.find((x) => x.id === id)!;
      const lock = valueOf(el.attrs.locked ?? '{false}');
      if (lock.kind === 'switch' && lock.on) return refuse({ code: 'element/locked', args: { id }, why: `"${id}" is locked: unlock it first` });
      children = el.children;
    }
    stops = v.stops.filter((s) => !picked(s));
    if (!stops.length) {
      // TSX has no separate scalar beside the list. Only a sole value or an explicit local zero is unambiguous.
      const rest = v.stops.length === 1 ? v.stops : v.stops.filter((s) => s.at === 0);
      if (rest.length !== 1)
        return refuse({ code: 'key/no_rest', args: { attr: e.attr }, why: `${e.attr} has no unambiguous resting value: set it to one value instead` });
      const value = rest[0]!.value;
      return setAttr(tree, e.element, e.attr, typeof value === 'string' ? textSource(value) : `{${value}}`);
    }
    return setAttr(tree, e.element, e.attr, sourceOf({ ...v, stops }, true));
  } else if (e.move !== undefined) {
    const by = e.move;
    stops = v.stops.map((s) => (picked(s) ? { ...s, at: v.numeric ? round(s.at + by) : s.at + by } : s));
    const bad = checkKeyStops(f.el.tag, e.attr, stops);
    if (bad) return refuse(bad);
    if (e.copy) stops.push(...v.stops.filter(picked));
    const times = stops.map((s) => s.at).sort((a, b) => a - b);
    if (times.some((t, k) => k > 0 && t - times[k - 1]! < SAME))
      return refuse({ code: 'key/collision', args: { attr: e.attr }, why: 'two keyframes would be at the same time' });
    stops.sort((a, b) => a.at - b.at);
  } else {
    const ease = e.ease!;
    if (Array.isArray(ease) ? ease.length !== 4 || ease.some((n) => !Number.isFinite(n)) : !ease)
      return refuse({ code: 'key/invalid_ease', args: {}, why: 'an ease is a name or [x1, y1, x2, y2]' });
    stops = v.stops.map((s) => (picked(s) ? { ...s, ease } : s));
  }
  // through setAttr, so keys shared from a file's const are written into it
  return setAttr(tree, f.path.join('/'), e.attr, canonValue(sourceOf({ ...v, stops })));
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
