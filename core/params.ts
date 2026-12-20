// The values a person tunes on a code element or a component, whatever declares them (a code element's params, a
// component's schema.json), as one list of five kinds: number, color, boolean, text, choice. And their keyframes read
// back as stops ({ t, v, ease }, what edit_elements' keyframes take), with the moments any of them has a stop at: the
// keyframes A, B, C a person steps through. Nothing new is stored: the stops are the element's anim segments.
import { anchorValue } from './placement.ts';
import { easeSpec } from './core.ts';
import { isShapeKind, SHAPE_KINDS, SHAPE_REST } from './shapes.ts';
import type { Compiled, CompiledLayer, CompiledSegment, ComponentSchema, Ease, PropSchema, Segment, Tokens, Value } from './types.ts';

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
  graded?: Grader[];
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
    description: s.description,
    group: typeof s['x-moga-group'] === 'string' && s['x-moga-group'].trim() ? s['x-moga-group'].trim() : undefined,
    value,
    keyable: !!s['x-m3e-animatable'],
  });
}

const clean = (p: Param): Param => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) as Param;

/** The values a person tunes on an element: a code element's declared params, a component's schema props (by the
 * schema's order, each with its group), a video's sound, none for any other kind. */
export function paramsOf(type: string, props: Record<string, unknown>, schema?: Pick<ComponentSchema, 'properties'>, luts: string[] = []): Param[] {
  if (type === 'code') {
    const declared = (props.params ?? {}) as Record<string, CodeParam>;
    return Object.entries(declared).map(([name, d]) => {
      const kind = (PARAM_TYPES as string[]).includes(String(d.type)) ? (d.type as ParamType) : 'number';
      return clean({
        name,
        prop: `param:${name}`,
        label: d.label || name,
        type: kind,
        min: d.min,
        max: d.max,
        step: d.step,
        unit: d.unit,
        options: kind === 'choice' ? d.options : undefined,
        value: props[`param:${name}`] ?? d.default,
        keyable: kind === 'number' || kind === 'color',
      });
    });
  }
  if (type === 'adjustment') return adjustmentParams(props, luts);
  if (type === 'video') return videoParams(props);
  if (type === 'audio') return videoParams(props).filter((p) => p.prop === 'volume');
  if (type === 'shape' || type === 'rect') return shapeParams(props);
  if (type === 'component' && schema)
    return Object.entries(schema.properties ?? {}).flatMap(([name, s]) => componentParam(name, s as PropSchema & Record<string, unknown>, props) ?? []);
  return [];
}

/** The same controls are available on a TSX node and on an element's transform or sound. */
export const SLIDER_RANGES = {
  scale: { min: 0, max: 4, step: 0.01 },
  rotate: { min: -360, max: 360, step: 1 },
  opacity: { min: 0, max: 1, step: 0.01 },
  volume: { min: 0, max: 2, step: 0.01 },
} as const;

/** A video's own sound as the values a person tunes: its volume (1 = as recorded, keyframed for a duck or a swell) and
 * whether it is muted (switched, not keyframed). core.ts videoSound reads them. */
function videoParams(props: Record<string, unknown>): Param[] {
  return [
    {
      name: 'volume',
      prop: 'volume',
      label: 'Volume',
      type: 'number',
      ...SLIDER_RANGES.volume,
      value: typeof props.volume === 'number' ? props.volume : 1,
      keyable: true,
    },
    { name: 'muted', prop: 'muted', label: 'Mute', type: 'boolean', value: props.muted === true, keyable: false },
  ];
}

/** An adjustment element's grade as the values a person tunes, each keyframed as its own prop (core/grade.ts gradeOf
 * reads them, with these ranges and resting values); its LUT's strength only when it has a LUT. Its LUT is a choice
 * among the project's (`luts`, "/media/luts/<name>.cube"; "" for none), switched, not keyframed; stacking looks is
 * several adjustment elements, each grading what the one before made. */
const ADJUSTMENT: { name: string; label: string; min: number; max: number; step: number; unit?: string; rest: number; lut?: true }[] = [
  { name: 'opacity', label: 'Strength', min: 0, max: 1, step: 0.01, rest: 1 },
  { name: 'lutMix', label: 'LUT strength', min: 0, max: 1, step: 0.01, rest: 1, lut: true },
  { name: 'exposure', label: 'Exposure', min: -4, max: 4, step: 0.05, unit: 'EV', rest: 0 },
  { name: 'contrast', label: 'Contrast', min: -1, max: 1, step: 0.01, rest: 0 },
  { name: 'saturation', label: 'Saturation', min: 0, max: 2, step: 0.01, rest: 1 },
  { name: 'temperature', label: 'Temperature', min: -1, max: 1, step: 0.01, rest: 0 },
  { name: 'tint', label: 'Tint', min: -1, max: 1, step: 0.01, rest: 0 },
];
function adjustmentParams(props: Record<string, unknown>, luts: string[]): Param[] {
  const lut = typeof props.lut === 'string' && props.lut !== '';
  const look: Param = {
    name: 'lut',
    prop: 'lut',
    label: 'LUT',
    type: 'choice',
    options: [...new Set(['', ...luts, ...(lut ? [props.lut as string] : [])])],
    value: lut ? props.lut : '',
    keyable: false,
  };
  return [
    look,
    ...ADJUSTMENT.filter((a) => !a.lut || lut).map((a) =>
      clean({
        name: a.name,
        prop: a.name,
        label: a.label,
        type: 'number',
        min: a.min,
        max: a.max,
        step: a.step,
        unit: a.unit,
        value: typeof props[a.name] === 'number' ? props[a.name] : a.rest,
        keyable: true,
      }),
    ),
  ];
}

/** A shape's outline and paint as the values a person tunes: its kind (a box, or a path of its own, when none), a
 * polygon's sides or a star's points and inner radius, the corner radius, and its fill and stroke. A shape drawing a
 * line through a depth space (points) has none: its line is its own. */
function shapeParams(props: Record<string, unknown>): Param[] {
  if (Array.isArray(props.points)) return [];
  const kind = isShapeKind(props.kind) ? props.kind : '';
  const n = (k: string, d: number) => (typeof props[k] === 'number' ? props[k] : d);
  const out: Param[] = [{ name: 'kind', prop: 'kind', label: 'Shape', type: 'choice', options: ['', ...SHAPE_KINDS], value: kind, keyable: false }];
  if (kind === 'polygon' || kind === 'star')
    out.push({
      name: 'sides',
      prop: 'sides',
      label: kind === 'star' ? 'Points' : 'Sides',
      type: 'number',
      min: kind === 'star' ? 2 : 3,
      max: 24,
      step: 1,
      value: n('sides', SHAPE_REST.sides[kind]),
      keyable: true,
    });
  if (kind === 'star')
    out.push({
      name: 'inner',
      prop: 'inner',
      label: 'Inner radius',
      type: 'number',
      min: 0,
      max: 1,
      step: 0.01,
      value: n('inner', SHAPE_REST.inner),
      keyable: true,
    });
  if (kind !== 'ellipse')
    out.push({
      name: 'radius',
      prop: 'radius',
      label: 'Corner radius',
      type: 'number',
      min: 0,
      max: 400,
      step: 1,
      unit: 'px',
      value: n('radius', 0),
      keyable: true,
    });
  out.push(
    { name: 'fill', prop: 'fill', label: 'Fill', type: 'color', value: props.fill ?? '', keyable: true },
    { name: 'stroke', prop: 'stroke', label: 'Stroke', type: 'color', value: props.stroke ?? '', keyable: true },
    {
      name: 'strokeWidth',
      prop: 'strokeWidth',
      label: 'Stroke width',
      type: 'number',
      min: 0,
      max: 64,
      step: 0.5,
      unit: 'px',
      value: n('strokeWidth', props.d !== undefined || kind ? 8 : 2),
      keyable: true,
    },
  );
  return out;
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

/** Integer switches, counts and seeds are not continuous curves. Their existing editing paths are unchanged. */
export const canFitProp = (prop: string) => !['front', 'sides', 'typed', 'staggerSeed'].includes(prop);

const PX = new Set(['x', 'y', 'z', 'w', 'h', 'blur', 'clipX', 'clipY', 'clipW', 'clipH', 'clipR', 'fontSize', 'lens', 'focus']);
const DEGREES = new Set(['rotate', 'tiltX', 'tiltY', 'roll']);

/** The kinds of element drawn in the frame, which have a place and a look of their own (TRANSFORM_PARAMS). */
const TRANSFORMED = new Set(['shape', 'rect', 'text', 'image', 'video', 'component', 'code', 'html', 'composition']);

/** An element's place and look, as an After Effects layer's transform: x and y (not on one that follows a path), scale,
 * rotation and opacity, each keyframed as its own prop; a nested composition also its timing in the one it is placed
 * in (in: where in its own clock it starts, rate: how fast it plays), set where they rest. */
function transformParams(layer: CompiledLayer): Param[] {
  const props = layer.props as Record<string, unknown>;
  const n = (k: string, d: number) => (typeof props[k] === 'number' ? (props[k] as number) : d);
  // A polyline in depth is drawn point by point from a world-space origin, without a local box.
  const anchors = Array.isArray(props.points) ? [] : (['anchorX', 'anchorY'] as const);
  const out: Param[] = anchors.map((prop) => ({
    name: prop,
    prop,
    label: prop === 'anchorX' ? 'Anchor X' : 'Anchor Y',
    type: 'number',
    step: 1,
    unit: 'px',
    value: anchorValue(prop, props),
    keyable: true,
    group: 'transform',
  }));
  if (!layer.path?.length)
    out.push(
      { name: 'x', prop: 'x', label: 'X', type: 'number', step: 1, unit: 'px', value: n('x', 960), keyable: true, group: 'transform' },
      { name: 'y', prop: 'y', label: 'Y', type: 'number', step: 1, unit: 'px', value: n('y', 540), keyable: true, group: 'transform' },
    );
  out.push(
    { name: 'scale', prop: 'scale', label: 'Scale', type: 'number', ...SLIDER_RANGES.scale, value: n('scale', 1), keyable: true, group: 'transform' },
    {
      name: 'rotate',
      prop: 'rotate',
      label: 'Rotation',
      type: 'number',
      ...SLIDER_RANGES.rotate,
      unit: '°',
      value: n('rotate', 0),
      keyable: true,
      group: 'transform',
    },
    {
      name: 'opacity',
      prop: 'opacity',
      label: 'Opacity',
      type: 'number',
      ...SLIDER_RANGES.opacity,
      value: n('opacity', 1),
      keyable: true,
      group: 'transform',
    },
  );
  if (layer.type === 'composition' && typeof props.composition === 'string')
    out.push(
      { name: 'in', prop: 'in', label: 'In', type: 'number', min: 0, step: 0.1, unit: 's', value: n('in', 0), keyable: false, group: 'timing' },
      { name: 'rate', prop: 'rate', label: 'Speed', type: 'number', min: 0.1, max: 4, step: 0.05, value: n('rate', 1), keyable: false, group: 'timing' },
    );
  return out;
}

/** Tunable params plus already-keyed, continuous numeric tracks written directly on this element, including
 * position, depth, scale and opacity. No extra controls for unanimated props or motion supplied by an asset/preset. */
export function elementParams(
  layer: CompiledLayer,
  schema: Pick<ComponentSchema, 'properties'> | undefined,
  fps: number,
  tokens: Tokens,
  luts?: string[],
  authored: readonly Segment[] = [],
) {
  const params = layer.id === '@camera' ? [] : paramsOf(layer.type, layer.props as Record<string, unknown>, schema, luts);
  const keyed = new Map<string, CompiledSegment[]>();
  for (const segment of layer.anim) {
    const track = keyed.get(segment.prop) ?? [];
    track.push(segment);
    keyed.set(segment.prop, track);
  }
  const count = new Map<string, number>();
  for (const seg of authored) count.set(seg.prop, (count.get(seg.prop) ?? 0) + 1);
  // where it is and how it shows, on every element that is drawn, keyframed or not (a value moved by a motion preset
  // rather than by its own keyframes is left out, as it cannot be keyframed here without fighting the preset)
  if (layer.id !== '@camera' && TRANSFORMED.has(layer.type))
    for (const t of transformParams(layer))
      if ((keyed.get(t.prop)?.length ?? 0) === (count.get(t.prop) ?? 0) && !params.some((p) => p.prop === t.prop))
        params.push(params.some((p) => p.name === t.name) ? { ...t, name: `transform:${t.prop}` } : t);
  // Extra tracks have no schema order. Saving a keyframe rewrites its segments at the end of anim.
  for (const prop of [...count.keys()].sort()) {
    if ((prop === 'anchorX' || prop === 'anchorY') && Array.isArray(layer.props.points)) continue;
    if (!canFitProp(prop) || params.some((p) => p.prop === prop || p.name === prop)) continue;
    if (layer.path?.length && (prop === 'x' || prop === 'y')) continue;
    const track = keyed.get(prop);
    if (!track || track.length !== count.get(prop)) continue;
    const value = layer.props[prop] ?? track[0]?.from;
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const stops = stopsOf(track, value, fps, tokens);
    if (!stops.every((s) => typeof s.v === 'number' && Number.isFinite(s.v))) continue;
    params.push({
      name: prop,
      prop,
      label: /^[xyzwh]$/.test(prop) ? prop.toUpperCase() : prop,
      type: 'number',
      value,
      keyable: true,
      ...(PX.has(prop) ? { unit: 'px' } : DEGREES.has(prop) ? { unit: '°' } : {}),
    });
  }
  const stops: Record<string, Stop[]> = {};
  for (const p of params) {
    const segs = keyed.get(p.prop);
    if (segs?.length) stops[p.name] = stopsOf(segs, p.value, fps, tokens);
  }
  return { params: params.map((p): Param & { stops?: Stop[] } => (stops[p.name] ? { ...p, stops: stops[p.name] } : p)), keys: keysOf(stops, fps) };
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

/** Divides a param's stops at frame `rel` (seconds `relS`) into left and right halves for `split_element`. */
export function splitParamStops(
  stops: Stop[],
  rel: number,
  relS: number,
  fps: number,
  mix: (a: unknown, b: unknown, p: number) => unknown,
  here: unknown,
): { left: Stop[]; right: Stop[] } {
  const f = (s: Stop) => Math.round(s.t * fps);
  if (f(stops[stops.length - 1]!) < rel) return { left: stops, right: [{ t: 0, v: here ?? stops[stops.length - 1]!.v }] };
  if (f(stops[0]!) > rel) return { left: [{ t: 0, v: here ?? stops[0]!.v }], right: stops.map((s) => ({ ...s, t: (f(s) - rel) / fps })) };
  const both = splitStop(stops, relS, fps, mix, here);
  return {
    left: both.filter((s) => f(s) <= rel),
    right: both.filter((s) => f(s) >= rel).map((s, k) => ({ ...s, t: (f(s) - rel) / fps, ...(k === 0 ? { ease: undefined } : {}) })),
  };
}

/** The tokens a list of params needs to be drawn between its keyframes by anyone else (the Studio works out the values
 * at the playhead itself): those its values and stops name, and the curve a stop that names none moves on. */
export function paramTokens(params: { value?: unknown; stops?: Stop[] }[], tokens: Tokens): Tokens {
  const refs = new Set<string>();
  const put = (v: unknown) => {
    if (typeof v === 'string' && /^\{[^{}]+\}$/.test(v)) refs.add(v.slice(1, -1));
  };
  for (const p of params) {
    put(p.value);
    for (const s of p.stops ?? []) {
      put(s.v);
      put(s.ease);
      if (s.ease === undefined) put(STOP_EASE);
    }
  }
  const out: Tokens = {};
  for (const r of refs) if (tokens[r]) out[r] = tokens[r];
  return out;
}

/** An adjustment element that grades an element: its id, name, the LUT it applies and its window (composition time). */
export type Grader = { id: string; name?: string; lut?: string; start: number; end: number };

/** The adjustment elements that grade an element: those drawn after it in its own group, then those drawn after the
 * group it is in, and so up to the composition (an adjustment grades everything drawn before it in its group,
 * runtime/adjust.ts). A composition nested by reference is compiled on its own, so a grade in the outer one never
 * reaches here when that composition is opened by itself. Nearest first. */
export function gradersOf(c: Pick<Compiled, 'groups'>, id: string): Grader[] {
  const groups = new Map(c.groups.map((g) => [g.id, g]));
  let g = c.groups.find((x) => x.layers.some((l) => l.id === id));
  let item: { group?: string; layer?: string } = { layer: id };
  const out: Grader[] = [];
  while (g) {
    const i = g.children.findIndex((ch) => (item.layer !== undefined ? ch.layer === item.layer : ch.group === item.group));
    for (const ch of g.children.slice(i + 1)) {
      const l = ch.layer !== undefined ? g.layers.find((x) => x.id === ch.layer) : undefined;
      if (l?.type !== 'adjustment') continue;
      out.push({
        id: l.id,
        ...(l.name !== undefined ? { name: l.name } : {}),
        ...(typeof l.props.lut === 'string' ? { lut: l.props.lut } : {}),
        start: +l.start.toFixed(3),
        end: +l.end.toFixed(3),
      });
    }
    item = { group: g.id };
    g = g.parent !== null ? groups.get(g.parent) : undefined;
  }
  return out;
}
