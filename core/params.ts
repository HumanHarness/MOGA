// The values a person tunes on an element, whatever declares them: every element's built-in values by its type
// (core/param-catalog.ts: where it sits, how it shows, its type's own; a camera's; a sound's volume), a code element's
// params, a component's schema.json. One list in groups, each value one of six kinds: number, color, boolean, text,
// choice, focus. And their keyframes read back as stops ({ t, v, ease }, what edit_elements' keyframes take), with the
// moments any of them has a stop at: the keyframes A, B, C a person steps through. Nothing new is stored: the stops
// are the element's anim segments.
import { easeSpec } from './core.ts';
import { builtInGroups, labelKey, type BuiltIn, type ParamGroup, type ValueKind } from './param-catalog.ts';
import type { CompiledLayer, CompiledSegment, ComponentSchema, Ease, PropSchema, Segment, Tokens, Value } from './types.ts';

export type { ParamGroup } from './param-catalog.ts';
export type ParamType = ValueKind;
/** The kinds a code element's params and a component's props come in (focus is a camera's alone). */
export const PARAM_TYPES: ParamType[] = ['number', 'color', 'boolean', 'text', 'choice'];

/** One value a person tunes: the name it is set by (a built-in prop's own name; a code element's or component's
 * value by the name its page or component reads it), the prop that holds it ("x", "param:<name>" on a code element,
 * "attr:<name>" on a component), what a person calls it (labelKey: the Studio's word for it, in every language), its
 * group, its kind and range, its resting value, whether a keyframe can move it, whether it shows without unfolding
 * (common: the rest fold under 另外 N 个值 unless keyed), and the one control it is drawn in with others (compound). */
export type Param = {
  name: string;
  prop: string;
  label: string;
  labelKey?: string;
  group: ParamGroup;
  type: ParamType;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: string[];
  description?: string;
  value: unknown;
  keyable: boolean;
  common: boolean;
  compound?: 'clip';
};

/** A stop of a prop's keyframes: at t (seconds from the element's start) it is v, eased into from the stop before. */
export type Stop = { t: number; v: unknown; ease?: unknown };

/** A code element's declaration of one value (add_code's params). */
export type CodeParam = {
  type?: string;
  label?: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: string[];
  default?: unknown;
};

/** A component prop that names a colour: marked as a colour token, or a colour by default. */
const COLOR_DEFAULT = /^(#[0-9a-f]{3,8}|\{md\.sys\.color\.[^}]+\}|\{[^}]*colou?r[^}]*\})$/i;
const isColorProp = (s: PropSchema & Record<string, unknown>) =>
  s['x-m3e-token'] === 'color' || s.format === 'color' || (typeof s.default === 'string' && COLOR_DEFAULT.test(s.default));

/** A component prop as a param, or null for what has no control (a list, an object). */
function componentParam(name: string, s: PropSchema & Record<string, unknown>, props: Record<string, unknown>): Param | null {
  const attrs = (props.attrs ?? {}) as Record<string, unknown>;
  const value = props[`attr:${name}`] ?? attrs[name] ?? s.default;
  const type: ParamType | null =
    s.type === 'boolean'
      ? 'boolean'
      : s.type === 'number'
        ? 'number'
        : s.type === 'string'
          ? s.enum?.length
            ? 'choice'
            : isColorProp(s)
              ? 'color'
              : 'text'
          : null;
  if (!type) return null;
  const num = (k: string) => (typeof s[k] === 'number' ? (s[k] as number) : undefined);
  return clean({
    name,
    prop: `attr:${name}`,
    label: typeof s.title === 'string' && s.title ? s.title : name,
    type,
    min: s.minimum,
    max: s.maximum,
    step: num('multipleOf') ?? num('x-moga-step'),
    unit: typeof s['x-moga-unit'] === 'string' ? (s['x-moga-unit'] as string) : undefined,
    options: type === 'choice' ? s.enum : undefined,
    group: 'component',
    description: s.description,
    value,
    keyable: !!s['x-m3e-animatable'],
    common: true,
  });
}

const clean = (p: Param): Param => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) as Param;

/** A built-in value as a param: its prop's value on the element, else where it rests. */
const builtIn = (group: ParamGroup, b: BuiltIn, props: Record<string, unknown>): Param =>
  clean({
    name: b.prop,
    prop: b.prop,
    label: b.label,
    labelKey: labelKey(group, b.prop),
    group,
    type: b.type,
    min: b.min,
    max: b.max,
    step: b.step,
    unit: b.unit,
    options: b.options,
    value: props[b.prop] ?? b.rest,
    keyable: b.keyable,
    common: !!b.common,
    compound: b.compound,
  });

/** A code element's declared params. */
function codeParams(props: Record<string, unknown>): Param[] {
  const declared = (props.params ?? {}) as Record<string, CodeParam>;
  return Object.entries(declared).map(([name, d]) => {
    const kind = (PARAM_TYPES as string[]).includes(String(d.type)) ? (d.type as ParamType) : 'number';
    return clean({
      name,
      prop: `param:${name}`,
      label: d.label || name,
      group: 'code',
      type: kind,
      min: d.min,
      max: d.max,
      step: d.step,
      unit: d.unit,
      options: kind === 'choice' ? d.options : undefined,
      value: props[`param:${name}`] ?? d.default,
      keyable: kind === 'number' || kind === 'color',
      common: true,
    });
  });
}

/**
 * The values a person tunes on an element, by its kind (its type; "camera" for a camera, "group" for a composition of
 * elements, which has none): where it sits, how it shows, its type's own (core/param-catalog.ts), then a code
 * element's declared params or a component's schema props (by the schema's order). A param or attr named as a
 * built-in prop keeps its name, and that built-in is left out, so every name is one value.
 */
export function paramsOf(kind: string, props: Record<string, unknown>, schema?: Pick<ComponentSchema, 'properties'>): Param[] {
  const own =
    kind === 'code'
      ? codeParams(props)
      : kind === 'component' && schema
        ? Object.entries(schema.properties ?? {}).flatMap(([name, s]) => componentParam(name, s as PropSchema & Record<string, unknown>, props) ?? [])
        : [];
  const taken = new Set(own.map((p) => p.name));
  const has = (b: BuiltIn) => !b.needs || b.needs.some((k) => props[k] !== undefined);
  const built = builtInGroups(kind).flatMap(([group, list]) => list.filter((b) => has(b) && !taken.has(b.prop)).map((b) => builtIn(group, b, props)));
  return [...built, ...own];
}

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

/** The curve into a keyframe a person adds: M3's standard easing (emphasized's calmer sibling), as a speed curve. */
export const KEY_EASE = [0.2, 0, 0, 1];

/** A param's stops with one moment set to a value: the stop there takes it, or a new stop goes in at that moment (the
 * ease into it is the one into the stop after). */
export function withStop(stops: Stop[], t: number, v: unknown, fps: number): Stop[] {
  const f = Math.round(t * fps);
  const i = stops.findIndex((s) => Math.round(s.t * fps) === f);
  if (i >= 0) return stops.map((s, k) => (k === i ? { ...s, v } : s));
  const after = stops.findIndex((s) => Math.round(s.t * fps) > f);
  // the curve into it: the one into the stop after (the curve keeps its feel), else M3's standard bezier, which spans
  // the time from the stop before, so the value lands exactly on its keyframe (a spring would land when it settles)
  const ease = (after >= 0 ? stops[after] : stops.at(-1))?.ease ?? KEY_EASE;
  const stop: Stop = { t: f / fps, v, ...(stops.length ? { ease } : {}) };
  return after < 0 ? [...stops, stop] : [...stops.slice(0, after), stop, ...stops.slice(after)];
}

/** A param's stops as set_param writes them: like segmentsOf, but a stop alone holds its value (from and to the same)
 * rather than moving there from where the value rests, so a first keyframe changes nothing until a second one comes. */
export const paramSegments = (prop: string, stops: Stop[]): Segment[] =>
  stops.length === 1 ? [{ prop, from: stops[0]!.v as Value, to: stops[0]!.v as Value, at: stops[0]!.t }] : segmentsOf(prop, stops);

/** A param's stops without the one at a moment. */
export const withoutStop = (stops: Stop[], t: number, fps: number): Stop[] => stops.filter((s) => Math.round(s.t * fps) !== Math.round(t * fps));

/**
 * The params of a compiled element and its keyframes: each param with its stops, and the moments they make. The stops
 * are its own keyframes (what set_param and edit_elements' keyframes write); a value a motion preset moves says which
 * (presets), since a preset's moves are not keyframes to edit. kind: the element's type, or "camera" for a camera.
 */
export function elementParams(
  layer: CompiledLayer,
  schema: Pick<ComponentSchema, 'properties'> | undefined,
  fps: number,
  tokens: Tokens,
  kind: string = layer.type,
) {
  const params = paramsOf(kind, layer.props as Record<string, unknown>, schema);
  const stops: Record<string, Stop[]> = {};
  const presets: Record<string, string[]> = {};
  for (const p of params) {
    const mine = layer.anim.filter((g) => g.prop === p.prop);
    const keyed = mine.filter((g) => !g.preset);
    if (keyed.length) stops[p.name] = stopsOf(keyed, p.value, fps, tokens);
    const by = [...new Set(mine.flatMap((g) => (g.preset ? [g.preset] : [])))];
    if (by.length) presets[p.name] = by;
  }
  return {
    params: params.map((p) => ({ ...p, ...(stops[p.name] ? { stops: stops[p.name] } : {}), ...(presets[p.name] ? { presets: presets[p.name] } : {}) })),
    keys: keysOf(stops, fps),
  };
}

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

/** A param's stops with the one at a moment moved to another (on a whole frame; a stop already there gives way). */
export function movedStop(stops: Stop[], t: number, to: number, fps: number): Stop[] {
  const f = Math.round(t * fps),
    g = Math.round(to * fps);
  const s = stops.find((x) => Math.round(x.t * fps) === f);
  if (!s || f === g) return stops;
  return [...stops.filter((x) => x !== s && Math.round(x.t * fps) !== g), { ...s, t: g / fps }].sort((a, b) => a.t - b.t);
}

/** A param's stops with the curve into the one at a moment set: a speed curve [x1, y1, x2, y2], "linear", or a spring
 * token (which lands when it settles, not on the keyframe). */
export const easedStop = (stops: Stop[], t: number, ease: unknown, fps: number): Stop[] =>
  stops.map((s) => (Math.round(s.t * fps) === Math.round(t * fps) ? { ...s, ease } : s));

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

const isBezier = (e: unknown): e is Bezier => Array.isArray(e) && e.length === 4 && e.every((n) => typeof n === 'number' && Number.isFinite(n));

/**
 * A param's stops with a new one at a moment that keeps the motion as it was: between two stops whose curve is a speed
 * curve or linear, the stretch is cut exactly there (splitBezier), the new stop taking the value the curve reaches and
 * the first half's curve, the stop after it the second half's; a spring or a named curve cannot be cut, so the new stop
 * takes `here` (the value at that moment) and the same curve. Before the first stop or after the last, it holds `here`.
 * `mix` is the value p of the way from a to b, as a keyframe draws it (mixValue). A stop already there: unchanged.
 */
export function splitStop(stops: Stop[], t: number, fps: number, mix: (a: unknown, b: unknown, p: number) => unknown, here: unknown): Stop[] {
  const f = Math.round(t * fps);
  if (stops.some((s) => Math.round(s.t * fps) === f)) return stops;
  const i = stops.findIndex((s) => Math.round(s.t * fps) > f);
  if (i <= 0) return withStop(stops, t, here, fps);
  const a = stops[i - 1]!,
    b = stops[i]!;
  const at = f / fps;
  // the stretch as segmentsOf writes it: its time on whole milliseconds
  const u = (at - a.t) / +(b.t - a.t).toFixed(3);
  const put = (s: Stop, next: Stop) => [...stops.slice(0, i), s, next, ...stops.slice(i + 1)];
  const num = (v: unknown) => (typeof v === 'number' ? r6(v) : v);
  if (isBezier(b.ease)) {
    const { p, left, right } = splitBezier(b.ease, u);
    return put({ t: at, v: num(mix(a.v, b.v, p)), ease: left }, { ...b, ease: right });
  }
  if (b.ease === 'linear') return put({ t: at, v: num(mix(a.v, b.v, u)), ease: 'linear' }, b);
  return put({ t: at, v: here, ...(b.ease !== undefined ? { ease: b.ease } : {}) }, b);
}
