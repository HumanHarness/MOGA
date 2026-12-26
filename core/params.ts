// The values a person tunes on a code element or a component, whatever declares them (a code element's params, a
// component's schema.json), as one list of five kinds: number, color, boolean, text, choice. And their keyframes read
// back as stops ({ t, v, ease }, what edit_elements' keyframes take), with the moments any of them has a stop at: the
// keyframes A, B, C a person steps through. Nothing new is stored: the stops are the element's anim segments.
import { easeSpec } from './core.ts';
import type { CompiledSegment, Ease, Segment, Tokens, Value } from './types.ts';

export type ElementParams = {
  depth?: {
    mode: '2d' | '3d';
    projection: 'flat' | 'camera' | 'flat-camera' | 'gap' | 'default-50mm';
    camera?: string;
    inactive?: string[];
    reason?: string;
    enable?: string;
  };
  element: string;
  name?: string;
  type: string;
  tag?: string;
  start: number;
  end: number;
  fps: number;
  theme?: string;
  drivers?: import('./mapping-input.ts').Driver[];
  proposal?: import('./mapping-input.ts').MappingPlan;
  params: (Param & { stops?: Stop[] })[];
  keys?: ReturnType<typeof keysOf>;
  tokens?: Tokens;
  now?: Record<string, unknown>;
};

export type ParamType = 'number' | 'color' | 'boolean' | 'text' | 'choice';
export const PARAM_TYPES: ParamType[] = ['number', 'color', 'boolean', 'text', 'choice'];

/** One value a person tunes: the name the page or component reads it by, the prop that holds it ("param:<name>" on a
 * code element, "attr:<name>" on a component), what a person calls it, its kind and range, its resting value, and
 * whether a keyframe can move it. */
export type Param = {
  name: string;
  prop: string;
  label: string;
  type: ParamType;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: string[];
  description?: string;
  /** The part of the picture it changes (a component's "x-moga-group"); unset, it is in the one group of the rest. */
  group?: string;
  value: unknown;
  mapping?: import('./mapping-input.ts').Mapping;
  expected?: string | null;
  control?: import('./tsx-inputs.ts').RigControl;
  sources?: { element: string; attr: string }[];
  drives?: { element: string; attr: string }[];
  keyable: boolean;
};

/** A stop of a prop's keyframes: at t (seconds from the element's start) it is v, eased into from the stop before. */
export type Stop = { t: number; v: unknown; ease?: unknown };

/** The same controls are available on a TSX node and on an element's transform or sound. */
export const SLIDER_RANGES = {
  scale: { min: 0, max: 4, step: 0.01 },
  rotate: { min: -360, max: 360, step: 1 },
  opacity: { min: 0, max: 1, step: 0.01 },
  volume: { min: 0, max: 2, step: 0.01 },
} as const;

/** A segment's ease as a stop says it: a bezier as its four numbers, anything else as written. */
const stopEase = (e: CompiledSegment['ease']): unknown => (e && typeof e === 'object' && 'bezier' in e && Array.isArray(e.bezier) ? e.bezier : e);

/** A time on whole frames. */
const onFrame = (t: number, fps: number) => Math.round(t * fps) / fps;

/**
 * A prop's keyframes as stops, read back from its segments (in time order): a stop where a segment starts with a value
 * of its own or after a pause, and one where it lands (its dur, else where the next one takes over, else where its
 * ease settles). edit_elements' keyframes write them back as the same segments.
 */
export function stopsOf(segs: CompiledSegment[], rest: unknown, fps: number, tokens: Tokens): Stop[] {
  const sorted = [...segs].sort((a, b) => a.at - b.at);
  const out: Stop[] = [];
  const put = (s: Stop) => {
    const last = out.at(-1);
    if (last && Math.abs(last.t - s.t) < 0.5 / fps) {
      last.v = s.v;
      if (s.ease !== undefined) last.ease = s.ease;
    } else out.push(s);
  };
  let v = rest;
  sorted.forEach((seg, i) => {
    const at = onFrame(seg.at, fps);
    if (!out.length || seg.from !== undefined || at > out.at(-1)!.t + 0.5 / fps) put({ t: at, v: seg.from ?? v });
    const next = sorted[i + 1];
    const end = seg.dur && seg.dur > 0 ? seg.at + seg.dur : next ? next.at : seg.at + (easeSpec(seg, tokens)?.settle ?? 0);
    // a hold (from and to the same, no time of its own) is one stop: a value's only keyframe
    const hold = !seg.dur && next === undefined && seg.from !== undefined && JSON.stringify(seg.from) === JSON.stringify(seg.to);
    v = seg.to;
    if (hold) return;
    put({ t: onFrame(Math.max(end, seg.at + 1 / fps), fps), v, ...(seg.ease !== undefined ? { ease: stopEase(seg.ease) } : {}) });
  });
  return out;
}

/** The moments any of the params has a stop at, in time order: the keyframes a person steps through (A, B, C…), each
 * with the value of every param that has a stop there. */
export function keysOf(stops: Record<string, Stop[]>, fps: number): { t: number; values: Record<string, unknown> }[] {
  const at = new Map<number, Record<string, unknown>>();
  for (const [name, list] of Object.entries(stops))
    for (const s of list) {
      const f = Math.round(s.t * fps);
      const m = at.get(f) ?? {};
      m[name] = s.v;
      at.set(f, m);
    }
  return [...at.entries()].sort((a, b) => a[0] - b[0]).map(([f, values]) => ({ t: f / fps, values }));
}

/** Integer switches, counts and seeds are not continuous curves. Their existing editing paths are unchanged. */
export const canFitProp = (prop: string) => !['front', 'sides', 'typed', 'staggerSeed'].includes(prop);

/** The default ease into a stop that names none: the standard spatial spring. */
export const STOP_EASE = '{md.sys.motion.spring.standard.spatial.default}';

/** A prop's stops as the segments that draw them (what edit_elements' keyframes and set_param write): one stop alone
 * moves there from where the prop rests, at its moment; each later stop is a segment from the one before, its ease
 * the stop's (a bezier [x1, y1, x2, y2] spanning the time between them). */
export function segmentsOf(prop: string, stops: Stop[]): Segment[] {
  if (stops.length === 1) return [{ prop, to: stops[0]!.v as Value, at: stops[0]!.t }];
  const out: Segment[] = [];
  for (let k = 1; k < stops.length; k++) {
    const a = stops[k - 1]!,
      b = stops[k]!;
    const e = b.ease ?? STOP_EASE;
    out.push({ prop, from: a.v as Value, to: b.v as Value, at: a.t, dur: +(b.t - a.t).toFixed(3), ease: (Array.isArray(e) ? { bezier: e } : e) as Ease });
  }
  return out;
}

type Bezier = [number, number, number, number];
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * A speed curve [x1, y1, x2, y2] cut where its time reaches u (0–1), exactly (de Casteljau at the point whose x is u):
 * `p`, how far the value has gone there, and the two halves, each renormalised to a speed curve of its own over its
 * own time, so the first half from the start to p and the second from p to the end draw the same motion.
 */
export function splitBezier([x1, y1, x2, y2]: Bezier, u: number): { p: number; left: Bezier; right: Bezier } {
  const bx = (s: number) => 3 * (1 - s) * (1 - s) * s * x1 + 3 * (1 - s) * s * s * x2 + s * s * s;
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2;
    if (bx(m) < u) lo = m;
    else hi = m;
  }
  const s = (lo + hi) / 2;
  const at = (a: number[], b: number[]) => [a[0]! + (b[0]! - a[0]!) * s, a[1]! + (b[1]! - a[1]!) * s];
  const p1 = [x1, y1],
    p2 = [x2, y2];
  const a = at([0, 0], p1),
    b = at(p1, p2),
    c = at(p2, [1, 1]);
  const ab = at(a, b),
    bc = at(b, c);
  const [mx, my] = at(ab, bc) as [number, number];
  // a half the value does not move along has no curve of its own: any one draws it, so its time's
  const norm = (x: number, y: number, x0: number, y0: number, w: number, h: number) => [(x - x0) / w, Math.abs(h) > 1e-9 ? (y - y0) / h : (x - x0) / w];
  const [lx1, ly1] = norm(a[0]!, a[1]!, 0, 0, mx, my);
  const [lx2, ly2] = norm(ab[0]!, ab[1]!, 0, 0, mx, my);
  const [rx1, ry1] = norm(bc[0]!, bc[1]!, mx, my, 1 - mx, 1 - my);
  const [rx2, ry2] = norm(c[0]!, c[1]!, mx, my, 1 - mx, 1 - my);
  return { p: my, left: [lx1!, ly1!, lx2!, ly2!].map(r6) as Bezier, right: [rx1!, ry1!, rx2!, ry2!].map(r6) as Bezier };
}
