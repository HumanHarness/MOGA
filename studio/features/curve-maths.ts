// The curve area's maths, worked out without drawing anything (test/curve-maths.test.ts): a value's keyframes as the
// engine moves it (core/sampler.ts: core's easeSpec, easeAt and mixValue over the segments edit_elements writes,
// compiled once per list of keyframes and read by binary search, so it gives what keyedAt gives), each keyframe's curve
// as progress 0 → 1, a speed curve's handles and what a drag on one makes of it, the quadratic form (one control point
// Q, kept as the cubic [⅔Qx, ⅔Qy, ⅓+⅔Qx, ⅓+⅔Qy]), and the scale the plot is drawn on, from what the window shows.
import { easeAt } from '../../core/core.ts';
import { sampler, type Sampler } from '../../core/sampler.ts';
import type { EaseSpec, Tokens } from '../../core/types.ts';

export type Bez = [number, number, number, number];
/** A keyframe as element_params gives it: t from the element's start, its value, the curve into it. */
export type CurveStop = { t: number; v: unknown; ease?: unknown };
/** What the plot shows: the value itself, or each keyframe's move as progress from 0 to 1. */
export type CurveView = 'value' | 'speed';
/** What kind of curve leads into a keyframe: a speed curve (handles), a spring, a named curve, linear, or a token. */
export type EaseKind = 'bezier' | 'spring' | 'curve' | 'linear' | 'token';

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** A speed curve's four numbers, from a stop's ease as written ([x1, y1, x2, y2] or { bezier }), else null. */
export function bezOf(e: unknown): Bez | null {
  const b = e && typeof e === 'object' && !Array.isArray(e) && 'bezier' in e ? (e as { bezier: unknown }).bezier : e;
  return Array.isArray(b) && b.length === 4 && b.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (b as Bez) : null;
}

/** The kind of a stop's ease. A stop that names none moves on the standard spring (core/params.ts STOP_EASE). */
export function easeKind(e: unknown): EaseKind {
  if (bezOf(e)) return 'bezier';
  if (e === undefined || e === null) return 'token';
  if (e === 'linear' || (typeof e === 'object' && e && 'linear' in e)) return 'linear';
  if (typeof e === 'string') return /^\{[^}]+\}$/.test(e) ? 'token' : 'curve';
  if (typeof e === 'object' && e && ('bounce' in e || 'stiffness' in e)) return 'spring';
  if (typeof e === 'object' && e && 'curve' in e) return 'curve';
  return 'token';
}

// ---------------------------------------------------------------- quadratic ↔ cubic
/** The cubic a quadratic curve with control point Q is: its two handles two thirds of the way to Q from each end. */
export const fromQuad = ([qx, qy]: [number, number]): Bez => [
  round3((2 / 3) * qx),
  round3((2 / 3) * qy),
  round3(1 / 3 + (2 / 3) * qx),
  round3(1 / 3 + (2 / 3) * qy),
];
/** The control point of the quadratic nearest a cubic (the mean of what each handle says it is). */
export const quadOf = (b: Bez): [number, number] => [(1.5 * b[0] + (1.5 * b[2] - 0.5)) / 2, (1.5 * b[1] + (1.5 * b[3] - 0.5)) / 2];
/** A cubic that is a quadratic: its second handle sits a third over and up from its first. */
export const isQuad = (b: Bez) => Math.abs(b[2] - b[0] - 1 / 3) < 2e-3 && Math.abs(b[3] - b[1] - 1 / 3) < 2e-3;
/** A cubic made quadratic: its nearest quadratic, Q's time kept inside the move. */
export function toQuad(b: Bez): Bez {
  const [qx, qy] = quadOf(b);
  return fromQuad([clamp(qx, 0, 1), qy]);
}

/** Which handle a drag holds: the first or second of a cubic, or a quadratic's one point Q. */
export type Handle = '1' | '2' | 'q';
/** A speed curve with one handle dragged to (u, y), its own time and move: time stays within the move (0 to 1), the
 * value may swing past either end. Rounded to 3 places, as written. */
export function dragged(b: Bez, which: Handle, u: number, y: number): Bez {
  const x = clamp(u, 0, 1);
  if (which === 'q') return fromQuad([x, y]);
  const out: Bez = [...b];
  if (which === '1') [out[0], out[1]] = [round3(x), round3(y)];
  else [out[2], out[3]] = [round3(x), round3(y)];
  return out;
}

// ---------------------------------------------------------------- the engine's curves
const compiled = new WeakMap<readonly CurveStop[], { tokens: Tokens; s: Sampler }>();
/** A value's keyframes compiled (core/sampler.ts), once per list of keyframes and tokens: what every read below goes
 * through, so a plot that reads the value at each pixel never parses an ease twice. */
export function samplerOf(stops: readonly CurveStop[], tokens: Tokens): Sampler {
  const c = compiled.get(stops);
  if (c && c.tokens === tokens) return c.s;
  const s = sampler(stops, tokens);
  compiled.set(stops, { tokens, s });
  return s;
}
/** The curve into stop i, parsed as the engine parses it (null: it jumps). */
export const specInto = (stops: readonly CurveStop[], i: number, tokens: Tokens): EaseSpec | null => samplerOf(stops, tokens).spec(i);
/** How far the move into stop i has gone at t (seconds from the element's start): 0 at the stop before, 1 once it
 * lands, past 1 where it swings past. */
export const progressAt = (stops: readonly CurveStop[], i: number, t: number, tokens: Tokens, spec = specInto(stops, i, tokens)) =>
  easeAt(spec, t - stops[i - 1]!.t);
/** A number's value at t along its keyframes, as the stage draws it (what keyedAt gives over its segments). */
export function valueAt(stops: readonly CurveStop[], t: number, tokens: Tokens): number {
  return samplerOf(stops, tokens).numberAt(t);
}
/** The view a value can be shown in: a number both, anything else (a colour) only as speed. */
export const viewsOf = (stops: readonly CurveStop[]): CurveView[] => (stops.every((s) => typeof s.v === 'number') ? ['value', 'speed'] : ['speed']);

/** The keyframes a window (seconds from the element's start) shows, as indices [first, last]: those inside it, and the
 * one just outside each side, whose move into or out of it the window shows a part of. */
export function shownStops(s: Sampler, from: number, to: number): [number, number] {
  return [Math.max(0, s.after(from) - 1), Math.min(s.stops.length - 1, s.before(to) + 1)];
}

// ---------------------------------------------------------------- the plot's scale
/** The values the plot spans over the window `span` (seconds from the element's start): every value the curve passes
 * there (sampled `n` times, or the samples already taken: one per pixel), every keyframe there, and the speed-curve
 * handles of the moves there (so none leaves the plot and the scale does not jump when another is picked), with a
 * tenth's margin; in speed view 0 to 1 and whatever each move there swings to. Outside the window costs nothing. */
export function yRange(
  stops: readonly CurveStop[],
  view: CurveView,
  tokens: Tokens,
  span: [number, number],
  n = 400,
  samples?: Float64Array,
): [number, number] {
  let lo = view === 'speed' ? 0 : Infinity,
    hi = view === 'speed' ? 1 : -Infinity;
  const see = (v: number) => {
    if (!Number.isFinite(v)) return;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  };
  const sm = samplerOf(stops, tokens);
  const [from, to] = span;
  if (view === 'value') {
    if (stops.length === 1) see(Number(stops[0]!.v));
    const e = sm.extent(from, to);
    if (e) e.forEach(see);
    for (const v of samples ?? sm.sample(from, to, n)) see(v);
  }
  const [a, b] = shownStops(sm, from, to);
  for (let i = Math.max(1, a); i <= b; i++) {
    const s0 = stops[i - 1]!,
      s1 = stops[i]!;
    if (view === 'speed') {
      // as many looks at the move as it has of the window's samples, at least its ends and at most 60
      const k = Math.min(60, Math.max(2, Math.ceil((n * (s1.t - s0.t)) / Math.max(1e-9, to - from))));
      const spec = sm.spec(i);
      for (let j = 0; j <= k; j++) see(easeAt(spec, ((s1.t - s0.t) * j) / k));
    }
    const z = bezOf(s1.ease);
    if (!z) continue;
    if (view === 'speed') [z[1], z[3]].forEach(see);
    else {
      const v0 = Number(s0.v),
        d = Number(s1.v) - v0;
      [z[1], z[3]].forEach((y) => see(v0 + y * d));
    }
  }
  if (!(hi > lo)) {
    if (!Number.isFinite(lo)) lo = hi = 0;
    const d = Math.abs(hi) * 0.2 || 1;
    lo -= d;
    hi += d;
  }
  const pad = (hi - lo) * 0.1;
  return [lo - pad, hi + pad];
}

/** Round numbers for the plot's value lines, about `n` of them between lo and hi. */
export function niceTicks(lo: number, hi: number, n = 4): number[] {
  const span = hi - lo;
  if (!(span > 0)) return [lo];
  const mag = 10 ** Math.floor(Math.log10(span / n));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => span / m <= n + 0.5) ?? span / n;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

// ---------------------------------------------------------------- where things are drawn
/** The plot's frame: x of a moment (seconds from the element's start) and its inverse, y of a value and its inverse. */
export type Plot = {
  x: (t: number) => number;
  t: (x: number) => number;
  y: (v: number) => number;
  v: (y: number) => number;
};
export function plot(o: { left: number; width: number; from: number; to: number; top: number; bottom: number; range: [number, number] }): Plot {
  const span = o.to - o.from || 1;
  const [lo, hi] = o.range;
  return {
    x: (t) => o.left + ((t - o.from) / span) * o.width,
    t: (x) => o.from + ((x - o.left) / Math.max(1, o.width)) * span,
    y: (v) => o.bottom - ((v - lo) / (hi - lo)) * (o.bottom - o.top),
    v: (y) => lo + ((o.bottom - y) / (o.bottom - o.top)) * (hi - lo),
  };
}

/** The move into stop i in its own frame: (u, y), its time and move from 0 to 1, to the plot's pixels and back. In value
 * view a move that goes nowhere (the same value at both ends) has no frame. */
export function segFrame(stops: readonly CurveStop[], i: number, view: CurveView, p: Plot) {
  const a = stops[i - 1]!,
    b = stops[i]!;
  const gap = b.t - a.t;
  const v0 = Number(a.v),
    d = Number(b.v) - v0;
  if (view === 'value' && !(Math.abs(d) > 1e-9)) return null;
  return {
    px: (u: number, y: number): [number, number] => [p.x(a.t + u * gap), p.y(view === 'value' ? v0 + y * d : y)],
    uy: (x: number, y: number): [number, number] => [(p.t(x) - a.t) / gap, view === 'value' ? (p.v(y) - v0) / d : p.v(y)],
  };
}

/** How far (x, y) is from the segment from (ax, ay) to (bx, by): to its nearest point, an end when it lies past one. */
export function toSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax,
    dy = by - ay;
  const len = dx * dx + dy * dy;
  const u = len > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
  return Math.hypot(x - (ax + u * dx), y - (ay + u * dy));
}

/** The keyframes a box covers (indices), by where their points are drawn. */
export function inBox(points: readonly { i: number; x: number; y: number }[], box: { x0: number; y0: number; x1: number; y1: number }): number[] {
  const [ax, bx] = [Math.min(box.x0, box.x1), Math.max(box.x0, box.x1)];
  const [ay, by] = [Math.min(box.y0, box.y1), Math.max(box.y0, box.y1)];
  return points.filter((q) => q.x >= ax && q.x <= bx && q.y >= ay && q.y <= by).map((q) => q.i);
}

/** The keyframes a curve edit acts on: the picked ones that have a move into them, or with none picked the one at the
 * playhead (frame `at`). */
export function activeStops(stops: readonly CurveStop[], picked: readonly number[], at: number, fps: number): number[] {
  if (picked.length) return picked.filter((i) => i > 0 && i < stops.length).sort((a, b) => a - b);
  // the first stop on that frame, by binary search over the stops in time order
  let lo = 0,
    hi = stops.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (Math.round(stops[m]!.t * fps) < at) lo = m + 1;
    else hi = m;
  }
  const i = lo < stops.length && Math.round(stops[lo]!.t * fps) === at ? lo : -1;
  return i > 0 ? [i] : [];
}
/** Two lists of keyframes the same: what the curve area's picks compare by, so a playhead that moves within one
 * stretch changes nothing drawn. */
export const sameIds = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** A tokens map (what easeSpec reads) from list_tokens' answer. */
export const tokenMap = (list: readonly { ref: string; type?: string; value: unknown }[] | null | undefined): Tokens =>
  Object.fromEntries((list ?? []).map((x) => [x.ref.replace(/^\{|\}$/g, ''), { type: x.type, value: x.value }]));
