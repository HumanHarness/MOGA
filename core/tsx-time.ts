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
import { findElement, setAttr, swapAt, type AttrWritten } from './tsx-attr.ts';
import { sourceOf, textSource, valueAt, valueOf, type Stop } from './tsx-values.ts';
import { splitBezier } from './params.ts';
import { clamp, spring } from './core.ts';
import { namedEase } from './eases.ts';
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

/** The window of the element at `path` (its ids from the root), or why it has none that can be worked out here. */
export function windowOf(tree: TsxTree, path: string[]): Window | { why: string } {
  let els = tree.root;
  let start = 0;
  let end = Infinity;
  let parentStart = 0;
  let el = tree.root[0]!;
  for (const [k, id] of path.entries()) {
    el = els.find((e) => e.id === id)!;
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
  if (end === Infinity) return { why: 'the composition has no duration' };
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

type Bezier = [number, number, number, number];

const EASE_TOKENS: Record<string, Bezier> = {
  '{md.sys.motion.easing.emphasized}': [0.2, 0, 0, 1],
  '{md.sys.motion.easing.emphasized-decelerate}': [0.05, 0.7, 0.1, 1],
  '{md.sys.motion.easing.emphasized-accelerate}': [0.3, 0, 0.8, 0.15],
  '{md.sys.motion.easing.standard}': [0.2, 0, 0, 1],
  '{md.sys.motion.easing.standard-decelerate}': [0, 0, 0, 1],
  '{md.sys.motion.easing.standard-accelerate}': [0.3, 0, 1, 1],
  '{md.sys.motion.easing.linear}': [0, 0, 1, 1],
};

const SPRING_TOKENS: Record<string, { k: number; z: number }> = {
  '{md.sys.motion.spring.expressive.spatial.fast}': { k: 800, z: 0.6 },
  '{md.sys.motion.spring.expressive.spatial.default}': { k: 380, z: 0.8 },
  '{md.sys.motion.spring.expressive.spatial.slow}': { k: 200, z: 0.8 },
  '{md.sys.motion.spring.expressive.effects.fast}': { k: 3800, z: 1 },
  '{md.sys.motion.spring.expressive.effects.default}': { k: 1600, z: 1 },
  '{md.sys.motion.spring.expressive.effects.slow}': { k: 800, z: 1 },
  '{md.sys.motion.spring.standard.spatial.fast}': { k: 1400, z: 0.9 },
  '{md.sys.motion.spring.standard.spatial.default}': { k: 700, z: 0.9 },
  '{md.sys.motion.spring.standard.spatial.slow}': { k: 300, z: 0.9 },
  '{md.sys.motion.spring.standard.effects.fast}': { k: 3800, z: 1 },
  '{md.sys.motion.spring.standard.effects.default}': { k: 1600, z: 1 },
  '{md.sys.motion.spring.standard.effects.slow}': { k: 800, z: 1 },
};

const EXACT_CUBIC: Record<string, Bezier> = {
  in: [1 / 3, 0, 2 / 3, 0],
  out: [1 / 3, 1, 2 / 3, 1],
  inCubic: [1 / 3, 0, 2 / 3, 0],
  outCubic: [1 / 3, 1, 2 / 3, 1],
  inQuad: [1 / 3, 0, 2 / 3, 1 / 3],
  outQuad: [1 / 3, 2 / 3, 2 / 3, 1],
};

/** Parses a CSS hex or rgb/rgba color into straight [r, g, b, a] in 0..1, or null. */
function parseRgba(v: unknown): [number, number, number, number] | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s);
  if (hex) {
    let h = hex[1]!;
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    const r = parseInt(h.slice(0, 2), 16) / 255;
    const g = parseInt(h.slice(2, 4), 16) / 255;
    const b = parseInt(h.slice(4, 6), 16) / 255;
    const a = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1;
    return [r, g, b, a];
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(s);
  if (rgb) {
    return [Number(rgb[1]) / 255, Number(rgb[2]) / 255, Number(rgb[3]) / 255, rgb[4] === undefined ? 1 : Number(rgb[4])];
  }
  return null;
}

/** Mixes two TSX keyframe values at progress `p` (premultiplied sRGB for colors, matching engine KeySpace::Srgb). */
function mixStopValue(a: Stop['value'], b: Stop['value'], p: number): Stop['value'] {
  if (typeof a === 'number' && typeof b === 'number') return round(a + (b - a) * p);
  const ca = parseRgba(a);
  const cb = parseRgba(b);
  if (ca && cb) {
    const t = clamp(p, 0, 1);
    const pa = [ca[0] * ca[3], ca[1] * ca[3], ca[2] * ca[3], ca[3]];
    const pb = [cb[0] * cb[3], cb[1] * cb[3], cb[2] * cb[3], cb[3]];
    const pm = [0, 1, 2, 3].map((k) => pa[k]! + (pb[k]! - pa[k]!) * t);
    const alpha = clamp(pm[3]!, 0, 1);
    if (alpha <= 1e-6) return 'rgba(0, 0, 0, 0)';
    const ch = [0, 1, 2].map((k) => Math.round(clamp(pm[k]! / alpha, 0, 1) * 255));
    if (alpha >= 0.9999) return '#' + ch.map((x) => x.toString(16).padStart(2, '0')).join('');
    return `rgba(${ch[0]}, ${ch[1]}, ${ch[2]}, ${+alpha.toFixed(4)})`;
  }
  if (a === b) return a;
  return p < 0.5 ? a : b;
}

/** Cubic bezier representation of a Fritsch-Carlson auto-tangent smooth segment, matching engine/format keys.rs. */
function smoothBezier(stops: Stop[], i: number): Bezier | null {
  if (!stops.every((s) => typeof s.value === 'number')) return null;
  const a = stops[i - 1]!,
    b = stops[i]!;
  const span = b.at - a.at;
  const dv = (b.value as number) - (a.value as number);
  if (span <= 1e-9 || Math.abs(dv) <= 1e-9) return null;
  const slope = (k: number) => {
    if (k === 0 || k + 1 >= stops.length) return 0;
    const p = stops[k - 1]!,
      c = stops[k]!,
      n = stops[k + 1]!;
    const left = ((c.value as number) - (p.value as number)) / Math.max(c.at - p.at, 1e-9);
    const right = ((n.value as number) - (c.value as number)) / Math.max(n.at - c.at, 1e-9);
    if (left * right <= 0) return 0;
    const m = ((n.value as number) - (p.value as number)) / Math.max(n.at - p.at, 1e-9);
    return Math.sign(m) * Math.min(Math.abs(m), 3 * Math.min(Math.abs(left), Math.abs(right)));
  };
  const third = span / 3;
  return [1 / 3, (slope(i - 1) * third) / dv, 2 / 3, 1 - (slope(i) * third) / dv];
}

/** Parses a TSX ease into an exact cubic bezier when possible. */
function bezierOf(ease: Stop['ease'], stops: Stop[], i: number): Bezier | null {
  if (Array.isArray(ease) && ease.length === 4 && ease.every((n) => typeof n === 'number' && Number.isFinite(n))) return ease as Bezier;
  if (typeof ease !== 'string') return null;
  if (ease === 'smooth') return smoothBezier(stops, i);
  if (EASE_TOKENS[ease]) return EASE_TOKENS[ease]!;
  if (EXACT_CUBIC[ease]) return EXACT_CUBIC[ease]!;
  const m = /^cubic-bezier\(\s*([^)]+)\s*\)$/.exec(ease);
  if (m) {
    const nums = m[1]!.split(',').map((x) => Number(x.trim()));
    if (nums.length === 4 && nums.every(Number.isFinite) && nums[0]! >= 0 && nums[0]! <= 1 && nums[2]! >= 0 && nums[2]! <= 1) return nums as Bezier;
  }
  return null;
}

/** Evaluates a non-bezier TSX ease (spring token or named curve) at progress `u` and segment elapsed time `elapsed`. */
function evalEase(ease: string, u: number, elapsed: number): number {
  const sp = SPRING_TOKENS[ease];
  if (sp) return spring(elapsed, sp.k, sp.z);
  const aliased = ease === 'inOut' ? 'inOutCubic' : ease === 'in' ? 'inCubic' : ease === 'out' ? 'outCubic' : ease;
  const fn = namedEase(aliased);
  return fn ? fn(u) : u;
}

/** Splits a TSX attribute's keyframe stops at local time `cut`, preserving values, timing and curves across both halves. */
export function splitStops(stops: Stop[], cut: number, discrete = false): { head: Stop[]; tail: Stop[] } {
  const sorted = [...stops].sort((a, b) => a.at - b.at);
  const cutAt = round(cut);
  const rebase = (s: Stop): Stop => ({ ...s, at: round(s.at - cut) });
  const withoutEase = (s: Stop, at: number): Stop => ({ at, value: s.value });

  // Case 3: keyframe exactly at the split boundary
  const exact = sorted.findIndex((s) => Math.abs(s.at - cut) < SAME);
  if (exact >= 0) {
    return {
      head: sorted.slice(0, exact + 1),
      tail: [withoutEase(sorted[exact]!, 0), ...sorted.slice(exact + 1).map(rebase)],
    };
  }

  // Case 5: all keyframes strictly before the split -> second half holds final value at local time 0
  if (sorted[sorted.length - 1]!.at < cut - SAME) {
    return {
      head: sorted,
      tail: [{ at: 0, value: sorted[sorted.length - 1]!.value }],
    };
  }

  // Case 6: all keyframes strictly after the split -> first half holds first value, second keeps rebased keyframes
  if (sorted[0]!.at > cut + SAME) {
    return {
      head: [{ at: 0, value: sorted[0]!.value }],
      tail: sorted.map(rebase),
    };
  }

  // Case 4: animated segment crosses the split boundary (a.at < cut < b.at)
  const i = sorted.findIndex((s) => s.at > cut);
  const a = sorted[i - 1]!;
  const b = sorted[i]!;
  const isDiscreteStops = discrete || (!sorted.every((s) => typeof s.value === 'number') && (!parseRgba(a.value) || !parseRgba(b.value)));
  if (isDiscreteStops || b.ease === 'hold') {
    const holdEase = b.ease === 'hold' ? { ease: 'hold' as const } : {};
    return {
      head: [...sorted.slice(0, i), { at: cutAt, value: a.value, ...holdEase }],
      tail: [{ at: 0, value: a.value }, ...sorted.slice(i).map(rebase)],
    };
  }

  const span = b.at - a.at;
  const u = clamp((cut - a.at) / span, 0, 1);
  const bez = bezierOf(b.ease, sorted, i);
  if (bez) {
    const { p, left, right } = splitBezier(bez, u);
    const mid = mixStopValue(a.value, b.value, p);
    return {
      head: [...sorted.slice(0, i), { at: cutAt, value: mid, ease: left }],
      tail: [{ at: 0, value: mid }, { ...b, at: round(b.at - cut), ease: right }, ...sorted.slice(i + 1).map(rebase)],
    };
  }

  if (b.ease === undefined || b.ease === 'linear') {
    const mid = mixStopValue(a.value, b.value, u);
    return {
      head: [...sorted.slice(0, i), { at: cutAt, value: mid, ...(b.ease ? { ease: b.ease } : {}) }],
      tail: [{ at: 0, value: mid }, ...sorted.slice(i).map(rebase)],
    };
  }

  const p = evalEase(b.ease as string, u, cut - a.at);
  const mid = mixStopValue(a.value, b.value, p);
  return {
    head: [...sorted.slice(0, i), { at: cutAt, value: mid, ease: b.ease }],
    tail: [{ at: 0, value: mid }, ...sorted.slice(i).map(rebase)],
  };
}

/** Splits every keyframed attribute of `el` at local time `cut` into head and tail attribute maps. */
function splitAttrs(tree: TsxTree, el: TsxEl, cut: number): { head: Record<string, string>; tail: Record<string, string> } {
  const head: Record<string, string> = {};
  const tail: Record<string, string> = {};
  for (const [k, src] of Object.entries(el.attrs)) {
    const v = valueOf(src);
    if (v.kind === 'keys') {
      const discrete = isDiscrete(trackKind(tree, el, k, src) ?? '');
      const parts = splitStops(v.stops, cut, discrete);
      head[k] = canonValue(sourceOf({ ...v, stops: parts.head }));
      tail[k] = canonValue(sourceOf({ ...v, stops: parts.tail }));
    } else {
      head[k] = src;
      tail[k] = src;
    }
  }
  return { head, tail };
}

/** Splits children of `el` at local time `cut`: nodes sharing `el`'s clock get their keyframes split on both halves;
 * timed sub-elements inside a group keep their start on head and shift on tail. */
function splitChildren(tree: TsxTree, el: TsxEl, cut: number): { head: TsxEl[]; tail: TsxEl[] } {
  if (playsIn(el) && el.tag !== 'Video' && el.tag !== 'Audio' && el.tag !== 'Html') return { head: el.children, tail: el.children };
  if (el.attrs.time !== undefined) return { head: el.children, tail: el.children };
  const head: TsxEl[] = [];
  const tail: TsxEl[] = [];
  for (const c of el.children) {
    const s = numberOf(c, 'start');
    if (el.tag === 'Layer' || (s === undefined && c.attrs.duration === undefined && !playsIn(c))) {
      const attrs = splitAttrs(tree, c, cut);
      const kids = splitChildren(tree, c, cut);
      head.push({ ...c, attrs: attrs.head, children: kids.head });
      tail.push({ ...c, attrs: attrs.tail, children: kids.tail });
    } else if (typeof s !== 'number' && s !== undefined) {
      head.push(c);
      tail.push(c);
    } else {
      head.push(c);
      if (playsIn(c) && (s ?? 0) - cut < -SAME) {
        const attrs = playedIn(c, { ...c.attrs, start: num(0) }, -((s ?? 0) - cut));
        if (!('why' in attrs)) {
          tail.push({ ...c, attrs });
          continue;
        }
      }
      tail.push({ ...c, attrs: { ...c.attrs, start: num((s ?? 0) - cut) } });
    }
  }
  return { head, tail };
}

/** The element's keyframe lists, each shifted by `by` seconds (a head trim keeps them at their times). */
export function shiftKeys(el: TsxEl, by: number): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const [k, src] of Object.entries(el.attrs)) {
    const v = valueOf(src);
    attrs[k] = v.kind === 'keys' ? canonValue(sourceOf({ ...v, stops: v.stops.map((s) => ({ ...s, at: round(s.at + by) })) })) : src;
  }
  return attrs;
}

/** Whether an element has a time of its own: every layer does; a trim's `start` is a share of its path. A layer's
 * node has its layer's (see `found`). */
export const hasTime = (el: TsxEl) => el.tag !== 'Trim';

/** What plays from further into its source when its head is trimmed: `offset` seconds in, at its `speed`. A placed
 * composition or component does too: what it holds is not this file's to move. */
const playsIn = (el: TsxEl) => ['Video', 'Audio', 'Html'].includes(el.tag) || (/^[A-Z]/.test(el.tag) && !BUILT_IN.has(el.tag));
const BUILT_IN = new Set(
  'Composition Rect Ellipse Polygon Star Path Morph Camera Null Audio Repeat Units Outline Trim Image Shader Video Html Union Intersect Subtract Xor Text Group Layer Row Column Grade Blur Glow Displace Emitter Solver Instances Shadow Draw Output Note Section Marker'.split(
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
export function playedIn(el: TsxEl, attrs: Record<string, string>, by: number): Record<string, string> | { why: string } {
  if (!playsIn(el) || el.attrs.time !== undefined || by === 0) return attrs;
  const o = numberOf(el, 'offset') ?? 0;
  const r = ran(el, by);
  if (typeof o !== 'number') return attrs;
  if (r === null) return { why: `\`${el.id}\`'s speed ramps on a curve where it is cut: put a key there, or make that ramp linear` };
  return { ...attrs, offset: num(o + r) };
}

/** The element's children each started `by` seconds later on its clock: when its own start moves by -`by`, what it
 * holds stays at its time. A layer's nodes, and what has no start written, have their keyframes moved instead. */
function shiftChildren(el: TsxEl, by: number): TsxEl[] {
  if (playsIn(el) && el.tag !== 'Video' && el.tag !== 'Audio' && el.tag !== 'Html') return el.children;
  // a remapped time says the second its children play at, and its keys move with it: they stay where they are on it
  if (el.attrs.time !== undefined) return el.children;
  return el.children.map((c) => {
    const s = numberOf(c, 'start');
    if (el.tag === 'Layer' || (s === undefined && c.attrs.duration === undefined && !playsIn(c))) {
      return { ...c, attrs: shiftKeys(c, by), children: shiftChildren(c, by) };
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
function found(tree: TsxTree, names: string[]): { path: string[]; el: TsxEl }[] | { why: string } {
  const out: { path: string[]; el: TsxEl }[] = [];
  for (const n of names) {
    const f = findElement(tree, n);
    if ('why' in f) return f;
    if (f.path.length < 2) return { why: 'the composition itself has no place on its own timeline' };
    const up = f.path.length > 2 ? findElement(tree, f.path.slice(0, -1).join('/')) : null;
    if (up && !('why' in up) && up.el.tag === 'Layer') return { why: `\`${f.el.id}\` is a node of \`${up.el.id}\` and has its time: move or trim the layer` };
    if (!hasTime(f.el)) return { why: `\`${f.el.id}\` has no time of its own` };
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
    if (end - start < frame - SAME) return refuse(`\`${el.id}\` would last less than a frame`);
    if (start < -SAME) return refuse(`\`${el.id}\` would start before the composition`);
    // a head trim: what was on screen stays at its time; a clip shows from further in
    const attrs = e.edge === 'head' ? playedIn(el, shiftKeys(el, -e.by), e.by) : null;
    if (attrs && 'why' in attrs) return refuse(attrs.why as string);
    root = swapAt(root, path, (x) => {
      if (!attrs) return { ...x, attrs: { ...x.attrs, duration: clipTime(el, end - start) } };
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
  const locked = el.attrs.locked !== undefined ? valueOf(el.attrs.locked) : null;
  if (locked?.kind === 'switch' && locked.on)
    return refuse({ code: 'element/locked', args: { id: el.id }, why: `\`${el.id}\` is locked: unlock it first (set_layers locked false)` });
  const w = windowOf(tree, path);
  if ('why' in w) return refuse(w);
  const frame = 1 / fpsOf(tree);
  const end = ownEnd(el, w);
  if (e.at - w.start < frame - SAME || end - e.at < frame - SAME) return refuse(`a cut is inside \`${el.id}\`, at least a frame from either end`);
  const parent = path.slice(0, -1);
  const siblings = parent.length ? findElement(tree, parent.join('/')) : null;
  const taken = new Set((siblings && !('why' in siblings) ? siblings.el.children : tree.root).map((c) => c.id));
  const id = e.id ?? freeId(el.id, taken);
  if (taken.has(id)) return refuse(`\`${id}\` is taken`);
  const cut = e.at - w.start;
  const splitElAttrs = splitAttrs(tree, el, cut);
  const kids = splitChildren(tree, el, cut);
  const head: TsxEl = { ...el, attrs: { ...splitElAttrs.head, duration: clipTime(el, cut) }, children: kids.head };
  const tailAttrs = playedIn(el, splitElAttrs.tail, cut);
  if ('why' in tailAttrs) return refuse(tailAttrs.why as string);
  tailAttrs.start = clipTime(el, e.at - w.parentStart);
  if (el.attrs.duration !== undefined) tailAttrs.duration = clipTime(el, end - e.at);
  // its children keep their ids: they are told apart by their path (core/tsx-attr.ts findElement)
  const tail: TsxEl = { ...el, id, attrs: tailAttrs, children: kids.tail };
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
      return setAttr(tree, e.element, e.attr, typeof value === 'boolean' ? sourceOf({ kind: 'switch', on: value }) : textSource(String(value)));
    }
    if (!stops.length) return refuse(`${e.attr} keeps at least one keyframe: set it to one value instead`);
  } else if (e.move !== undefined) {
    const by = e.move;
    stops = v.stops.map((s) => (picked(s) ? { ...s, at: v.numeric ? round(s.at + by) : s.at + by } : s));
    if (e.copy) stops.push(...v.stops.filter(picked));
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
