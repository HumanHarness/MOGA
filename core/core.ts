// MOGA core (DP1): pure, deterministic evaluation of a motion document. No wall clock anywhere.
// Runs unchanged in Node and in the stage page (the stage server strips the types on the way out).
import type {
  Compiled,
  CompiledGroup,
  CompiledLayer,
  CompiledSegment,
  Doc,
  DocV1,
  EaseSpec,
  Layer,
  LayerType,
  Live,
  MotionLimits,
  MotionPreset,
  MotionUse,
  OffFrame,
  Props,
  UnknownMotion,
  Range,
  Segment,
  Sound,
  StaggerFrom,
  Time,
  Tokens,
  TokenTree,
  Value,
} from './types.ts';
export type * from './types.ts';
import { namedEase } from './eases.ts';
import { migrate } from './migrate.ts';
export { migrate, migrateDoc, migrateNote, DOC_VERSION, isV1 } from './migrate.ts';
export { namedEase } from './eases.ts';
export const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));

// ---------------------------------------------------------------- springs
// Unit step response of a mass-spring-damper (m = 1). stiffness k, damping ratio z.
export function spring(s: number, k: number, z: number): number {
  if (s <= 0) return 0;
  const w = Math.sqrt(k);
  if (z >= 1) {
    if (z === 1) return 1 - Math.exp(-w * s) * (1 + w * s);
    const r = Math.sqrt(z * z - 1),
      a = -w * (z - r),
      b = -w * (z + r);
    return 1 - (b * Math.exp(a * s) - a * Math.exp(b * s)) / (b - a);
  }
  const wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * s) * (Math.cos(wd * s) + ((z * w) / wd) * Math.sin(wd * s));
}
// A spring by feel (Apple's perceptual spring, as in SwiftUI and Anime.js spring({ bounce, duration })):
// stiffness = (2π / dur)², damping ratio = 1 − bounce, or 1 / (1 + bounce) below zero. bounce is in (−1, 1).
export function feltSpring(bounce: number, dur: number): { stiffness: number; damping: number } | null {
  if (!(bounce > -1 && bounce < 1 && dur > 0)) return null;
  return { stiffness: ((2 * Math.PI) / dur) ** 2, damping: bounce >= 0 ? 1 - bounce : 1 / (1 + bounce) };
}
// The same spring read back: its bounce and perceived duration (seconds), the words a person tunes by.
export function springFeel(k: number, z: number): { bounce: number; dur: number } {
  return { bounce: +(z <= 1 ? 1 - z : 1 / z - 1).toFixed(3), dur: +((2 * Math.PI) / Math.sqrt(k)).toFixed(3) };
}
// CSS cubic-bezier(x1, y1, x2, y2) at progress u (0–1): solve x(s) = u, return y(s).
export function bezier(u: number, [x1, y1, x2, y2]: [number, number, number, number]): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  const bx = (s: number) => 3 * (1 - s) * (1 - s) * s * x1 + 3 * (1 - s) * s * s * x2 + s * s * s;
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (bx(m) < u) lo = m;
    else hi = m;
  }
  const s = (lo + hi) / 2;
  return 3 * (1 - s) * (1 - s) * s * y1 + 3 * (1 - s) * s * s * y2 + s * s * s;
}
// seconds until the response stays within eps of 1 (memoised)
const settleCache = new Map<string, number>();
export function settleTime(k: number, z: number, eps = 0.001): number {
  const key = k + ':' + z + ':' + eps;
  const hit = settleCache.get(key);
  if (hit !== undefined) return hit;
  const dt = 1 / 240;
  let last = 0;
  for (let s = 0; s < 10; s += dt) if (Math.abs(1 - spring(s, k, z)) > eps) last = s;
  const out = +(last + dt).toFixed(3);
  settleCache.set(key, out);
  return out;
}

/** Motion limits when no style gives any. */
export const BASE_LIMITS: MotionLimits = {
  overshoot: { enter: 0.12, exit: 0.02, emphasis: 0.12, hold: 0.02, progress: 0 },
  settle: { enter: 1, exit: 0.5, emphasis: 1, hold: 4, progress: 30 },
  maxSpeed: 1800,
  minStagger: 0.03,
};
// The shape of a spring's unit step: how far past the target it swings (fraction of the move), how long until it
// settles, and its peak speed in moves per second (multiply by the distance for px/s). Memoised.
export type CurveStats = { overshoot: number; settle: number; peak: number };
const statsCache = new Map<string, CurveStats>();
export function curveStats(spec: EaseSpec): CurveStats {
  if (spec.kind === 'linear') return { overshoot: 0, settle: spec.d, peak: 1 / spec.d };
  const key = spec.kind === 'bezier' ? spec.p.join(',') + '/' + spec.d : spec.kind === 'curve' ? spec.name + '/' + spec.d : spec.k + ':' + spec.z;
  const hit = statsCache.get(key);
  if (hit) return hit;
  const dt = 1 / 1000;
  let max = 0,
    peak = 0,
    prev = 0;
  for (let s = dt; s < spec.settle + dt; s += dt) {
    const y = easeAt(spec, s);
    max = Math.max(max, y);
    peak = Math.max(peak, Math.abs(y - prev) / dt);
    prev = y;
  }
  const out = { overshoot: +Math.max(0, max - 1).toFixed(4), settle: spec.settle, peak: +peak.toFixed(2) };
  statsCache.set(key, out);
  return out;
}

// ---------------------------------------------------------------- stagger
// Start offsets (seconds) for a group, after Anime.js stagger(): each unit waits `each` per step of distance from where
// the wave starts. Points are unit centres (an index along a line, or x, y on the frame); a grid of layers waves out in
// rings. ease (a named curve) bends the spread: "in(2)" bunches the first ones, "out(2)" the last. seed fixes random.
export function staggerDelays(points: [number, number][], o: { each: number; from?: StaggerFrom; ease?: string; seed?: number }): number[] {
  const n = points.length;
  if (!n) return [];
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const from = o.from ?? 'first';
  let d: number[];
  if (from === 'random') {
    let s = Math.abs(Math.floor(o.seed ?? 1)) % 2147483646 || 1;
    const order = points.map((_, i) => [(s = (s * 16807) % 2147483647), i]).sort((a, b) => a[0] - b[0]);
    d = Array.from({ length: n }, () => 0);
    order.forEach(([, i], rank) => (d[i] = rank));
  } else {
    const origin: [number, number] =
      typeof from === 'number'
        ? points[clamp(Math.round(from), 0, n - 1)]
        : Array.isArray(from)
          ? [box[0] + (box[2] - box[0]) * from[0], box[1] + (box[3] - box[1]) * from[1]]
          : from === 'last'
            ? points[n - 1]
            : from === 'center' || from === 'edges'
              ? [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2]
              : points[0];
    // one step of the wave is the usual gap between neighbouring units
    const gaps = points
      .map((p, i) => Math.min(...points.filter((_, j) => j !== i).map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) || Infinity)))
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    const step = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 1;
    d = points.map((p) => Math.hypot(p[0] - origin[0], p[1] - origin[1]) / step);
    if (from === 'edges') {
      const m = Math.max(...d);
      d = d.map((x) => m - x);
    }
  }
  const max = Math.max(...d);
  const f = o.ease ? namedEase(o.ease) : null;
  return d.map((x) => +((f && max > 0 ? f(x / max) * max : x) * o.each).toFixed(4));
}

/** Start offsets of a split text's n units: props stagger (seconds a step, default one frame at 30 fps), staggerFrom, staggerEase, staggerSeed. */
export function unitDelays(props: Record<string, unknown>, n: number, tokens: Tokens): number[] {
  const each = Number(resolve(props.stagger as Value, tokens)) || 1 / 30;
  const from = props.staggerFrom as StaggerFrom | undefined;
  if (!from && !props.staggerEase) return Array.from({ length: n }, (_, i) => i * each);
  return staggerDelays(
    Array.from({ length: n }, (_, i) => [i, 0]),
    { each, from, ease: props.staggerEase as string | undefined, seed: Number(props.staggerSeed) || 1 },
  );
}

// ---------------------------------------------------------------- tokens
// DTCG tree -> flat map "color.primary" -> { type, value, dark }
// M3 Expressive tokens (tokens/m3e.json) carry every scheme under $extensions["m3e.modes"] keyed "<seed>/<variant>/<light|dark>";
// a document picks its scheme with meta.seed / meta.variant. Values are normalised for the stage:
// springs to { stiffness, damping }, "12px" dimensions to numbers.
export const DEFAULT_EASE = '{md.sys.motion.spring.standard.spatial.default}';
export const DEFAULT_SEED = 'classic-blue';
export const DEFAULT_VARIANT = 'tonal-spot';
type RawToken = { $type?: string; $value: unknown; $extensions?: { dark?: unknown; 'm3e.modes'?: Record<string, unknown> } };
function normalise(type: string | undefined, v: any): any {
  if (type === 'spring' && v && typeof v === 'object' && 'dampingRatio' in v) return { stiffness: v.stiffness, damping: v.dampingRatio };
  if (type === 'spring' && v && typeof v === 'object' && 'bounce' in v) return feltSpring(Number(v.bounce), Number(v.dur)) || v;
  if (type === 'dimension' && typeof v === 'string' && /^-?[\d.]+px$/.test(v)) return parseFloat(v);
  // DTCG transition: { duration: "930ms", timingFunction: [x1, y1, x2, y2] } -> { bezier, dur } in seconds
  if (type === 'transition' && v && typeof v === 'object' && Array.isArray(v.timingFunction))
    return {
      bezier: v.timingFunction,
      dur: typeof v.duration === 'string' && v.duration.endsWith('ms') ? parseFloat(v.duration) / 1000 : parseFloat(v.duration),
    };
  return v;
}
// Flattened once per token tree and scheme: a tree is not changed after it is made (mergeTokens makes a new one), and
// the flat form is shared, never changed in place.
const flatOf = new WeakMap<TokenTree, Map<string, Tokens>>();
export function flattenTokens(tree: TokenTree, scheme: { seed?: string; variant?: string } = {}): Tokens {
  const key = `${scheme.seed || DEFAULT_SEED}/${scheme.variant || DEFAULT_VARIANT}`;
  if (!tree || typeof tree !== 'object') return flatten(tree, key);
  let byScheme = flatOf.get(tree);
  if (!byScheme) flatOf.set(tree, (byScheme = new Map()));
  let out = byScheme.get(key);
  if (!out) byScheme.set(key, (out = flatten(tree, key)));
  return out;
}
function flatten(tree: TokenTree, key: string): Tokens {
  const out: Tokens = {};
  const walk = (node: TokenTree, prefix: string) => {
    for (const [k, v] of Object.entries(node || {})) {
      if (k.startsWith('$')) continue;
      const path = prefix ? prefix + '.' + k : k;
      if (v && typeof v === 'object' && '$value' in v) {
        const t = v as RawToken;
        const modes = t.$extensions?.['m3e.modes'];
        const light = modes?.[key + '/light'] ?? t.$value;
        const dark = modes?.[key + '/dark'] ?? t.$extensions?.dark;
        out[path] = { type: t.$type, value: normalise(t.$type, light), dark: dark === undefined ? undefined : normalise(t.$type, dark) };
      } else if (v && typeof v === 'object') walk(v as TokenTree, path);
    }
  };
  walk(tree, '');
  return out;
}
/** Merge token trees, later ones winning (M3 Expressive's, then MOGA's video additions, then a project's own). */
export function mergeTokens(...trees: TokenTree[]): TokenTree {
  const merge = (a: any, b: any): any => {
    if (!a || typeof a !== 'object' || !b || typeof b !== 'object' || '$value' in b || '$value' in a) return b;
    const o = { ...a };
    for (const [k, v] of Object.entries(b)) o[k] = k in o && v && typeof v === 'object' ? merge(o[k], v) : v;
    return o;
  };
  return trees.reduce((acc, t) => merge(acc, t || {}), {} as TokenTree);
}
export const isRef = (v: unknown): boolean => typeof v === 'string' && /^\{[^}]+\}$/.test(v);
export function resolve(v: any, tokens: Tokens, theme: string = 'light'): any {
  if (typeof v !== 'string' || !isRef(v)) return v;
  const t = tokens[v.slice(1, -1)];
  if (!t) return undefined;
  return theme === 'dark' && t.dark !== undefined ? t.dark : t.value;
}

// ---------------------------------------------------------------- colours
const hex = (h: string): number[] => {
  h = h.replace('#', '');
  if (h.length === 3)
    h = h
      .split('')
      .map((c) => c + c)
      .join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
const toHex = (c: number[]): string =>
  '#' +
  c
    .map((x) =>
      Math.round(clamp(x, 0, 255))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
export const isColor = (v: unknown): v is string => typeof v === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v);
function luminance(c: string): number {
  const [r, g, b] = hex(c).map((x) => {
    x /= 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

// ---------------------------------------------------------------- document
const LAYER_DEFAULTS = { x: 960, y: 540, w: 0, h: 0, opacity: 1, scale: 1, rotate: 0, z: 0, blur: 0 };
/** Resting values of the props a preset may move without the layer setting them: a split text's per-unit props and tracking. */
export const MOTION_DEFAULTS: Record<string, number> = { 'char:opacity': 1, 'char:y': 0, 'char:blur': 0, 'char:scale': 1, letterSpacing: 0 };
/** Camera at rest: centred on the frame, no zoom, everything in focus. */
export const CAMERA_ID = '@camera';
const cameraDefaults = (w: number, h: number) => ({ x: w / 2, y: h / 2, zoom: 1, focus: 0, aperture: 0 });

// ---------------------------------------------------------------- typing
// Typing that reads as a person: a steady rate, each character landing up to a frame early or late (the same
// jitter on every render), never before the one ahead of it. EX-2 in the benchmark; replaces a linear sweep.
export const TYPING_CPS = 14;
/** Scene-local time each grapheme of `text` appears at. */
export function typeTimes(text: string, typing: { at: number; cps: number }, fps: number): number[] {
  const out: number[] = [];
  Array.from(text).forEach((_, i) => {
    const jitter = (((i * 7919) % 3) - 1) / fps;
    out.push(Math.max(out[i - 1] ?? -Infinity, typing.at + i / typing.cps + (i ? jitter : 0)));
  });
  return out;
}
/** Frames a typed character takes to fade in. */
export const TYPE_FADE_FRAMES = 3;

// ---------------------------------------------------------------- time
// Frame-accurate time. A time in a document is seconds (2.667), frames ("80f") or beats ("4b", needs meta.bpm).
// compile() turns every time into a whole frame number and keeps seconds only as frame / fps, so every scene
// edge, keyframe and transition lands exactly on a frame and a render of frame n always shows the same thing.
// A time more than 1 ms off its nearest frame is snapped and reported (lint rule timeline/off-frame).
const FRAME_TOL = 0.001;
export function toFrames(v: Time, fps: number, bpm?: number): number {
  if (typeof v === 'number') return v * fps;
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*(f|b|s)?\s*$/.exec(String(v));
  if (!m) throw new Error(`bad time ${JSON.stringify(v)}: use seconds (2.5), frames ("75f") or beats ("4b")`);
  const n = parseFloat(m[1]);
  if (m[2] === 'f') return n;
  if (m[2] === 'b') {
    if (!bpm) throw new Error(`beat time ${JSON.stringify(v)} needs meta.bpm`);
    return (n * 60 * fps) / bpm;
  }
  return n * fps;
}
function snap(v: Time, fps: number, bpm: number | undefined, where: Omit<OffFrame, 'value' | 'frame' | 'off'>, offFrame: OffFrame[]): number {
  const raw = toFrames(v, fps, bpm);
  const f = Math.round(raw + 1e-9);
  if (Math.abs(raw - f) / fps > FRAME_TOL) offFrame.push({ ...where, value: v, frame: f, off: (raw - f) / fps });
  return f;
}
// [fromFrame, toFrame) of a selection: an element's or group's window, from/to times, or the whole timeline.
export function frameRange(c: Compiled, sel: { element?: string; from?: Time; to?: Time } = {}): Range {
  const fps = c.meta.fps;
  let a = 0,
    b = c.frames;
  if (sel.element) {
    const s = groupOf(c, sel.element) ?? layerOf(c, sel.element);
    if (!s) throw new Error(`element "${sel.element}" not found`);
    a = s.startFrame;
    b = s.endFrame;
  }
  if (sel.from !== undefined) a = Math.round(toFrames(sel.from, fps, c.meta.bpm));
  if (sel.to !== undefined) b = Math.round(toFrames(sel.to, fps, c.meta.bpm));
  a = Math.max(0, Math.min(a, c.frames));
  b = Math.max(a + 1, Math.min(b, c.frames));
  return { fromFrame: a, toFrame: b, from: a / fps, to: b / fps, frames: b - a };
}

// A preset value: a literal, a token, or "+N" / "-N" relative to where the layer rests (by replaces N).
const REL = /^([+-])(\d+(?:\.\d+)?)$/;
function presetValue(v: unknown, rest: unknown, tokens: Tokens, by?: number): Value {
  const m = typeof v === 'string' ? REL.exec(v) : null;
  if (!m) return v as Value;
  const base = Number(resolve(rest, tokens)) || 0;
  return base + (m[1] === '-' ? -1 : 1) * (by ?? parseFloat(m[2]));
}
// Motion presets used by a layer, turned into segments that remember their preset. A layer's own motion list
// replaces its asset's (it re-times the entrance); hand-keyed anim from both is kept.
function expandMotion(
  uses: MotionUse[],
  presets: Record<string, MotionPreset>,
  props: Props,
  tokens: Tokens,
  frame: (t: Time, field: string) => number,
  missing: (use: string) => void,
): (Omit<CompiledSegment, 'at'> & { atFrame: number })[] {
  return uses.flatMap((u, i) => {
    const p = presets[u.use];
    if (!p) {
      missing(u.use);
      return [];
    }
    const at = frame(u.at || 0, `motion[${i}].at`);
    return p.steps.map((st, j) => {
      const rest = props[st.prop] ?? (LAYER_DEFAULTS as Record<string, number>)[st.prop] ?? MOTION_DEFAULTS[st.prop];
      const to = st.to === undefined ? (rest as Value) : presetValue(st.to, rest, tokens, u.by);
      return {
        prop: st.prop,
        ...(st.from !== undefined ? { from: presetValue(st.from, rest, tokens, u.by) } : {}),
        to,
        ...(st.ease !== undefined ? { ease: st.ease } : {}),
        ...(st.dur !== undefined ? { dur: st.dur } : {}),
        atFrame: at + frame(st.at || 0, `motion[${i}].${u.use}.steps[${j}].at`),
        preset: u.use,
        role: p.role,
      };
    });
  });
}

// Load: flatten tokens, expand asset references and motion presets, snap times to frames. Returns a "compiled" doc:
// the composition and each of its groups, with the elements each holds placed on the composition's own clock.
export function compile(input: DocV1, tokenTree: TokenTree, nested?: Record<string, Compiled>): Compiled {
  const doc = migrate(input);
  // nested compositions first (one shared map, so a composition nested twice compiles once and every depth sees it)
  if (!nested && doc.precomps) {
    nested = {};
    for (const [name, d] of Object.entries(doc.precomps)) nested[name] = compile({ ...d, precomps: undefined }, tokenTree, nested);
  }
  const tokens = flattenTokens(tokenTree, { seed: doc.meta?.seed, variant: doc.meta?.variant });
  const assets = doc.assets || {};
  const meta: Compiled['meta'] = { fps: 30, width: 1920, height: 1080, theme: 'light', ...doc.meta };
  const fps = meta.fps,
    bpm = meta.bpm;
  const offFrame: OffFrame[] = [];
  const unknownMotion: UnknownMotion[] = [];
  const presets = doc.motion || {};
  const at = (t: Time, where: Omit<OffFrame, 'value' | 'frame' | 'off'>) => snap(t, fps, bpm, where, offFrame);

  function camera(cam: NonNullable<Doc['camera']>, group: string, startFrame: number, endFrame: number): CompiledLayer {
    const props = { ...cameraDefaults(meta.width, meta.height), ...cam.props };
    const where = (field: string) => ({ group, layer: CAMERA_ID, field });
    const keyed = (cam.anim || []).map((seg, j): CompiledSegment => ({ ...seg, at: at(seg.at || 0, where(`anim[${j}].at`)) / fps }));
    const moved = expandMotion(
      cam.motion || [],
      presets,
      props,
      tokens,
      (t, field) => at(t, where(field)),
      (use) => unknownMotion.push({ layer: CAMERA_ID, use }),
    ).map(({ atFrame, ...seg }): CompiledSegment => ({ ...seg, at: atFrame / fps }));
    return { id: CAMERA_ID, type: 'shape', group, props, anim: [...moved, ...keyed], start: startFrame / fps, end: endFrame / fps, startFrame, endFrame };
  }

  function layer(l: Layer, group: string, startFrame: number, endFrame: number): CompiledLayer {
    const a = l.use ? assets[l.use] : null;
    const props: Props = { ...LAYER_DEFAULTS, ...(a && a.props), ...l.props };
    // a nested composition is drawn at its own size unless the layer gives a box
    const child = (l.type || (a && a.type)) === 'composition' ? nested?.[String(props.composition)] : undefined;
    if (child && !props.w) props.w = child.meta.width;
    if (child && !props.h) props.h = child.meta.height;
    const keyed = [...((a && a.anim) || []), ...(l.anim || [])].map((seg, j): CompiledSegment => ({
      ...seg,
      at: at(seg.at || 0, { layer: l.id, field: `anim[${j}].at` }) / fps,
    }));
    const moved = expandMotion(
      l.motion || (a && a.motion) || [],
      presets,
      props,
      tokens,
      (t, field) => at(t, { layer: l.id, field }),
      (use) => unknownMotion.push({ layer: l.id, use }),
    ).map(({ atFrame, ...seg }): CompiledSegment => ({ ...seg, at: atFrame / fps }));
    const {
      motion: _m,
      typing: ty,
      path: pa,
      start: _s,
      end: _e,
      elements: _el,
      camera: _c,
      transition: _t,
      background: _b,
      ...rest
    } = {
      ...a,
      ...l,
    } as Layer & { motion?: unknown; preview?: unknown };
    delete (rest as { preview?: unknown }).preview;
    const typing = ty && { at: at(ty.at || 0, { layer: l.id, field: 'typing.at' }) / fps, cps: Number(ty.cps) || TYPING_CPS };
    const path = pa?.length
      ? pa.map((p, i) => ({ at: at(p.at, { layer: l.id, field: `path[${i}].at` }) / fps, x: Number(p.x), y: Number(p.y) })).sort((p, q) => p.at - q.at)
      : undefined;
    return {
      ...rest,
      ...(typing ? { typing } : {}),
      ...(path ? { path } : {}),
      // a rectangle is a shape with no path (an asset may still say rect)
      type: shapeOf((l.type || (a && a.type))!),
      group,
      props,
      anim: [...moved, ...keyed],
      start: startFrame / fps,
      end: endFrame / fps,
      startFrame,
      endFrame,
    };
  }

  const groups: CompiledGroup[] = [];
  // the sound track: every audio element, on the composition's clock (it is heard, not drawn, so it is no layer)
  const sounds: Sound[] = [];
  // a group and everything in it, its window [startFrame, endFrame) on the composition's clock
  function place(
    id: string,
    parent: string | null,
    elements: Layer[],
    startFrame: number,
    endFrame: number,
    extra: Pick<CompiledGroup, 'transition' | 'background' | 'camera'>,
  ): void {
    const g: CompiledGroup = {
      id,
      index: groups.length,
      parent,
      start: startFrame / fps,
      end: endFrame / fps,
      startFrame,
      endFrame,
      ...extra,
      layers: [],
      children: [],
    };
    groups.push(g);
    for (const l of elements) {
      const s = startFrame + (l.start === undefined ? 0 : at(l.start, { layer: l.id, field: 'start' }));
      const e = l.end === undefined ? endFrame : startFrame + at(l.end, { layer: l.id, field: 'end' });
      if (isGroup(l)) {
        const transition = l.transition && {
          type: l.transition.type,
          dur: l.transition.dur === undefined ? undefined : at(l.transition.dur, { layer: l.id, field: 'transition.dur' }) / fps,
        };
        g.children.push({ group: l.id });
        place(l.id, id, l.elements || [], s, e, {
          ...(transition ? { transition } : {}),
          ...(l.background !== undefined ? { background: l.background } : {}),
          ...(l.camera ? { camera: camera(l.camera, l.id, s, e) } : {}),
        });
      } else if ((l.type || (l.use && assets[l.use]?.type)) === 'audio') {
        const p = { ...(l.use ? assets[l.use]?.props : {}), ...l.props };
        const sound: Sound = { src: String(p.src ?? ''), at: s / fps, dur: Math.max(0, e - s) / fps };
        for (const k of ['in', 'volume', 'fadeIn', 'fadeOut'] as const) if (typeof p[k] === 'number') sound[k] = p[k];
        if (sound.src) sounds.push(sound);
      } else {
        g.children.push({ layer: l.id });
        g.layers.push(layer(l, id, s, e));
      }
    }
  }
  const elements = doc.elements || [];
  // how long it lasts: meta.duration, or as long as its elements and groups say they last
  const ends = (ls: Layer[], from: number): number[] =>
    ls.flatMap((l) => {
      const s = from + (l.start === undefined ? 0 : toFrames(l.start, fps, bpm));
      return [...(l.end !== undefined ? [from + toFrames(l.end, fps, bpm)] : []), ...ends(l.elements || [], s)];
    });
  const endFrame = meta.duration !== undefined ? at(meta.duration, { field: 'meta.duration' }) : Math.round(Math.max(0, ...ends(elements, 0)) + 1e-9);
  place('', null, elements, 0, endFrame, doc.camera ? { camera: camera(doc.camera, '', 0, endFrame) } : {});
  const frames = Math.max(0, ...groups.map((g) => g.endFrame));
  if (sounds.length) meta.sounds = sounds;
  return { doc, tokens, groups, meta, frames, offFrame, unknownMotion, ...(nested ? { nested } : {}) };
}

/** The type an element draws as: rect is the old name of a shape with no path. */
export const shapeOf = (t: LayerType): LayerType => (t === 'rect' ? 'shape' : t);

/** A group: an element of type composition that holds its own elements (one that names a composition file is not). */
export const isGroup = (l: Pick<Layer, 'type' | 'elements'>): boolean => l.type === 'composition' && Array.isArray(l.elements);

/** Every element of a compiled composition that is not a group, in every group, in order. */
export const layersOf = (c: Compiled): CompiledLayer[] => c.groups.flatMap((g) => g.layers);

/**
 * Every element of a document that is not a group, at any depth, with the group it is in ("" for none). A version 1
 * document is read as version 2 (a copy) unless migrated is false: then its own elements are walked, so they can be edited in place.
 */
export function docLayers(doc: DocV1, migrated = true): { layer: Layer; group: string }[] {
  const out: { layer: Layer; group: string }[] = [];
  const walk = (ls: Layer[], group: string) => {
    for (const l of ls) {
      if (isGroup(l)) walk(l.elements || [], l.id);
      else out.push({ layer: l, group });
    }
  };
  walk((migrated ? migrate(doc) : doc).elements || [], '');
  return out;
}

/**
 * An element (or nested composition) of a document by id: the element, its JSON Pointer by index (for JSON Patch), its
 * pointer by ids (as history diffs name fields), and the list it is in; null when there is none.
 */
export function findElement(doc: Doc, id: string): { el: Layer; path: string; key: string; list: Layer[]; index: number } | null {
  const walk = (ls: Layer[], base: string, keyBase: string): ReturnType<typeof findElement> => {
    for (const [i, l] of ls.entries()) {
      if (l.id === id) return { el: l, path: `${base}/${i}`, key: `${keyBase}/${l.id}`, list: ls, index: i };
      if (isGroup(l)) {
        const f = walk(l.elements!, `${base}/${i}/elements`, `${keyBase}/${l.id}/elements`);
        if (f) return f;
      }
    }
    return null;
  };
  return walk(doc.elements || [], '/elements', '/elements');
}

/** Every element id in a document, groups included. */
export function elementIds(doc: Doc): string[] {
  const out: string[] = [];
  const walk = (ls: Layer[]) => {
    for (const l of ls) {
      out.push(l.id);
      if (isGroup(l)) walk(l.elements!);
    }
  };
  walk(migrate(doc).elements || []);
  return out;
}

/** A group of a compiled composition by id ("" is the composition itself). */
export const groupOf = (c: Compiled, id: string): CompiledGroup | undefined => c.groups.find((g) => g.id === id);

/** A compiled element (not a group) by id. */
export const layerOf = (c: Compiled, id: string): CompiledLayer | undefined => {
  for (const g of c.groups) {
    const l = g.layers.find((x) => x.id === id);
    if (l) return l;
  }
  return undefined;
};

/** The groups that share a group's parent, in order (the composition itself has none). */
export const siblingGroups = (c: Compiled, g: CompiledGroup): CompiledGroup[] => {
  if (g.parent === null) return [];
  const p = groupOf(c, g.parent)!;
  return p.children.filter((x) => x.group !== undefined).map((x) => groupOf(c, x.group!)!);
};
/** The group a group's transition replaces (the sibling before it), and the one that replaces it. */
export const prevGroup = (c: Compiled, g: CompiledGroup): CompiledGroup | undefined => {
  const s = siblingGroups(c, g);
  return s[s.indexOf(g) - 1];
};
export const nextGroup = (c: Compiled, g: CompiledGroup): CompiledGroup | undefined => {
  const s = siblingGroups(c, g);
  const i = s.indexOf(g);
  return i < 0 ? undefined : s[i + 1];
};
/**
 * An element with its own times (anim, typing, path) counted from its group's start instead of its own, for checks
 * that compare elements of one group on one clock.
 */
export function inGroupTime(l: CompiledLayer, g: CompiledGroup): CompiledLayer {
  const off = l.start - g.start;
  if (Math.abs(off) < 1e-9) return l;
  return {
    ...l,
    anim: l.anim.map((a) => ({ ...a, at: a.at + off })),
    ...(l.typing ? { typing: { ...l.typing, at: l.typing.at + off } } : {}),
    ...(l.path ? { path: l.path.map((p) => ({ ...p, at: p.at + off })) } : {}),
  };
}

/** The stretches a person sees as shots: every group, and the composition itself when it shows elements of its own or holds no group. */
export const shots = (c: Compiled): CompiledGroup[] => c.groups.filter((g) => g.parent !== null || g.layers.length || c.groups.length === 1);

/** The innermost group on screen at absolute time t (the composition itself when no group is). */
export function groupAtTime(c: Compiled, t: number): CompiledGroup {
  const live = groupsAt(c, t);
  return live.length ? live[live.length - 1].group : c.groups[0];
}

/** Whether an element shows at absolute time t: inside its window, or past it when it ends with its group (which plays on under a transition out). */
export const layerLive = (l: CompiledLayer, g: CompiledGroup, t: number): boolean => t >= l.start && (t < l.end || l.endFrame >= g.endFrame);

/**
 * The time inside a nested composition (a composition layer) at element-local time lt: in + (lt − start) × rate, held on
 * its first frame before start; past its end it starts over (loop) or is gone (null).
 */
export function nestedTime(p: Record<string, any>, lt: number, child: Compiled): number | null {
  const len = duration(child);
  if (!(len > 0)) return null;
  const t = (Number(p.in) || 0) + Math.max(0, lt - (Number(p.start) || 0)) * (p.rate === undefined ? 1 : Number(p.rate));
  // on a frame of its own (its frame rate can differ from the outer one), so its renders stay frame-exact too
  const fps = child.meta.fps;
  const on = (x: number) => Math.floor(x * fps + 1e-6) / fps;
  if (p.loop) return on(((t % len) + len) % len);
  return t < len ? on(Math.max(0, t)) : null;
}

/** Common composition sizes by name: landscape 16:9 at 720p to 4K, vertical 9:16 for short video, square, 4:5 and 4:3. */
export const FORMATS: Record<string, { width: number; height: number; label: string }> = {
  '720p': { width: 1280, height: 720, label: '16:9 HD 1280×720' },
  '1080p': { width: 1920, height: 1080, label: '16:9 Full HD 1920×1080' },
  '2k': { width: 2560, height: 1440, label: '16:9 2K 2560×1440' },
  '4k': { width: 3840, height: 2160, label: '16:9 4K UHD 3840×2160' },
  vertical: { width: 1080, height: 1920, label: '9:16 vertical 1080×1920 (short video)' },
  'vertical-2k': { width: 1440, height: 2560, label: '9:16 vertical 2K 1440×2560' },
  'vertical-4k': { width: 2160, height: 3840, label: '9:16 vertical 4K 2160×3840' },
  square: { width: 1080, height: 1080, label: '1:1 square 1080×1080' },
  portrait: { width: 1080, height: 1350, label: '4:5 portrait 1080×1350 (feed post)' },
  '4:3': { width: 1440, height: 1080, label: '4:3 1440×1080' },
};

/** Names of the compositions a document nests directly (its composition layers, through assets too). */
export function nestedNames(doc: Doc): string[] {
  const out = new Set<string>();
  for (const { layer: l } of docLayers(doc)) {
    const a = l.use ? doc.assets?.[l.use] : undefined;
    if ((l.type || a?.type) !== 'composition') continue;
    const name = l.props?.composition ?? a?.props?.composition;
    if (typeof name === 'string' && name) out.add(name);
  }
  return [...out];
}

export function easeSpec(seg: Pick<Segment, 'ease' | 'dur'>, tokens: Tokens): EaseSpec | null {
  const e = seg.ease || DEFAULT_EASE;
  if (typeof e === 'string' && isRef(e)) {
    const t = tokens[e.slice(1, -1)];
    if (t && t.type === 'spring' && Number.isFinite(t.value.stiffness))
      return { kind: 'spring', k: t.value.stiffness, z: t.value.damping, settle: settleTime(t.value.stiffness, t.value.damping) };
    if (t && t.type === 'transition') return bezierSpec(t.value);
    if (t && t.value && typeof t.value === 'object' && 'curve' in t.value) return curveSpec(t.value.curve, t.value.dur);
    return null;
  }
  if (typeof e === 'object' && 'bezier' in e) return bezierSpec(e);
  if (typeof e === 'object' && 'stiffness' in e) return { kind: 'spring', k: e.stiffness, z: e.damping, settle: settleTime(e.stiffness, e.damping) };
  if (typeof e === 'object' && 'bounce' in e) {
    const s = feltSpring(Number(e.bounce), Number(e.dur));
    return s && { kind: 'spring', k: s.stiffness, z: s.damping, settle: settleTime(s.stiffness, s.damping) };
  }
  if (typeof e === 'object' && 'curve' in e) return curveSpec(e.curve, e.dur);
  if (typeof e === 'string' && e !== 'linear') return curveSpec(e, seg.dur || 0.5);
  if (e === 'linear' || (typeof e === 'object' && 'linear' in e)) {
    const d = (typeof e === 'object' && 'linear' in e && e.linear) || seg.dur || 0.5;
    return { kind: 'linear', d, settle: d };
  }
  return null;
}
function bezierSpec(v: { bezier?: unknown; dur?: unknown }): EaseSpec | null {
  const p = v.bezier;
  const d = Number(v.dur);
  if (!Array.isArray(p) || p.length !== 4 || !p.every((n) => Number.isFinite(n)) || !(d > 0)) return null;
  return { kind: 'bezier', p: p as [number, number, number, number], d, settle: d };
}
function curveSpec(name: unknown, dur: unknown): EaseSpec | null {
  const d = Number(dur);
  if (typeof name !== 'string' || !namedEase(name) || !(d > 0)) return null;
  return { kind: 'curve', name, d, settle: d };
}
/** Progress along a parsed ease (easeSpec) s seconds in. */
export function easeAt(spec: EaseSpec | null, s: number): number {
  if (!spec) return s >= 0 ? 1 : 0;
  if (spec.kind === 'spring') return spring(s, spec.k, spec.z);
  if (spec.kind === 'bezier') return bezier(s / spec.d, spec.p);
  if (spec.kind === 'curve') return s <= 0 ? 0 : s >= spec.d ? 1 : namedEase(spec.name)!(s / spec.d);
  return clamp(s / spec.d);
}
/**
 * How far a move has gone `s` seconds after it began, on an ease as a layer's keyframe takes one (a spring token, a
 * cubic bezier, a felt spring { bounce, dur }, a named curve): 0 at the start, 1 once settled, past 1 where a spring
 * swings past. What a project component's renderAt moves its own parts with (ctx.ease), so they move as layers do.
 */
export function easeProgress(ease: Segment['ease'] | string, s: number, tokens: Tokens, dur?: number): number {
  return easeAt(easeSpec({ ease: ease as Segment['ease'], dur }, tokens), s);
}
/** A value between two (numbers, or colours as hex), p of the way, tokens resolved: what a keyframe draws. */
export function mixValue(a: Value, b: Value, p: number, tokens: Tokens, theme = 'light'): Value {
  return lerp(a, b, p, tokens, theme);
}
function lerp(a: Value, b: Value, p: number, tokens: Tokens, theme: string): Value {
  a = resolve(a, tokens, theme);
  b = resolve(b, tokens, theme);
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * p;
  if (isColor(a) && isColor(b)) {
    const x = hex(a),
      y = hex(b);
    return toHex(x.map((v, i) => v + (y[i] - v) * p));
  }
  return p < 0.5 ? a : b;
}

// Props of one element at element-local time `lt` (seconds since it started), tokens resolved, with the motion
// instructions that derive from other motion applied on top: follow, wiggle, stretch.
export function layerProps(layer: CompiledLayer, lt: number, c: Compiled, theme?: string): Record<string, any> {
  const out = keyedProps(layer, lt, c, theme);
  if (layer.follow) applyFollow(out, layer, lt, c, theme);
  if (layer.wiggle) applyWiggle(out, layer, lt);
  if (layer.stretch) applyStretch(out, layer, lt, c, theme);
  return out;
}

// ---------------------------------------------------------------- motion instructions
// General instructions any element can take on top of its props, keys and presets; effects are made of them.
//   follow:  { of, props?, delay?, amount? }  take another element's motion (its change from rest), later: overlap,
//            follow-through, a label riding its card, trails
//   wiggle:  { props?, freq?, amp?, seed? }    smooth seeded noise: handheld, idle life, nerves
//   stretch: number | { amount, max? }         squash and stretch along the way it moves, from its own speed
const FOLLOW_PROPS = ['x', 'y', 'rotate', 'scale'];
const MAX_FOLLOW = 8;
function findLayer(c: Compiled, id: string): CompiledLayer | undefined {
  for (const g of c.groups) for (const l of g.layers) if (l.id === id) return l;
}
function applyFollow(out: Record<string, any>, layer: CompiledLayer, lt: number, c: Compiled, theme: string | undefined, depth = 0) {
  const f = layer.follow!;
  const lead = findLayer(c, f.of);
  if (!lead || lead === layer || depth > MAX_FOLLOW) return;
  const t = layer.start + lt - (f.delay ?? 0.1);
  const now = depth < MAX_FOLLOW ? layerProps(lead, t - lead.start, c, theme) : keyedProps(lead, t - lead.start, c, theme);
  // its motion is its change from where it starts: the follower starts where it is and moves as much, later
  const rest = keyedProps(lead, 0, c, theme);
  const k = f.amount ?? 1;
  for (const p of f.props ?? FOLLOW_PROPS) {
    const a = Number(now[p]),
      b = Number(rest[p]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    const base = Number(out[p] ?? (p === 'scale' ? 1 : 0));
    out[p] = p === 'scale' ? base * (b ? 1 + (a / b - 1) * k : 1) : base + (a - b) * k;
  }
}
/** Smooth value noise in [-1, 1]: cosine-blended random values on whole steps, the same for the same seed. */
function noise(seed: number, x: number): number {
  const h = (n: number) => {
    let v = Math.imul(n ^ seed, 0x27d4eb2d);
    v ^= v >>> 15;
    v = Math.imul(v, 0x85ebca6b);
    v ^= v >>> 13;
    return ((v >>> 0) / 0xffffffff) * 2 - 1;
  };
  const i = Math.floor(x);
  const u = (1 - Math.cos((x - i) * Math.PI)) / 2;
  return h(i) * (1 - u) + h(i + 1) * u;
}
const WIGGLE_AMP: Record<string, number> = { x: 6, y: 6, rotate: 1.5, scale: 0.02, opacity: 0.1 };
function applyWiggle(out: Record<string, any>, layer: CompiledLayer, lt: number) {
  const w = layer.wiggle!;
  const props = w.props ?? ['x', 'y'];
  const seed0 = [...`${layer.id}:${w.seed ?? 0}`].reduce((a, ch) => Math.imul(a ^ ch.charCodeAt(0), 16777619), 2166136261);
  props.forEach((p, k) => {
    const amp = Array.isArray(w.amp) ? (w.amp[k] ?? w.amp.at(-1)) : (w.amp ?? WIGGLE_AMP[p] ?? 1);
    // two octaves, so it wanders without looking like a sine
    const v = noise(seed0 + k * 977, lt * (w.freq ?? 1.5)) * 0.75 + noise(seed0 + k * 977 + 31, lt * (w.freq ?? 1.5) * 2.3) * 0.25;
    out[p] = Number(out[p] ?? (p === 'scale' || p === 'opacity' ? 1 : 0)) + v * Number(amp);
  });
}
const STRETCH_MAX = 0.3;
function applyStretch(out: Record<string, any>, layer: CompiledLayer, lt: number, c: Compiled, theme: string | undefined) {
  const s = typeof layer.stretch === 'number' ? { amount: layer.stretch } : layer.stretch!;
  const h = 1 / (c.meta.fps * 2);
  const a = keyedProps(layer, lt - h, c, theme),
    b = keyedProps(layer, lt + h, c, theme);
  if (layer.follow) {
    applyFollow(a, layer, lt - h, c, theme);
    applyFollow(b, layer, lt + h, c, theme);
  }
  const vx = (Number(b.x) - Number(a.x)) / (2 * h),
    vy = (Number(b.y) - Number(a.y)) / (2 * h);
  const speed = Math.hypot(vx, vy);
  if (!Number.isFinite(speed) || speed < 1) return;
  // at amount 1, 1000 px/s on a 1080-pixel-tall frame stretches it by 10 %; volume kept (sx × sy = 1)
  const k = Math.min(s.max ?? STRETCH_MAX, (s.amount * 0.1 * speed * (1080 / c.meta.height)) / 1000);
  out.stretch = { angle: (Math.atan2(vy, vx) * 180) / Math.PI, sx: 1 + k, sy: 1 / (1 + k) };
}

function keyedProps(layer: CompiledLayer, lt: number, c: Compiled, theme?: string): Record<string, any> {
  theme = theme || c.meta.theme;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(layer.props)) out[k] = resolve(v, c.tokens, theme);
  const byProp: Record<string, CompiledSegment[]> = {};
  for (const seg of layer.anim) (byProp[seg.prop] = byProp[seg.prop] || []).push(seg);
  for (const [prop, segs] of Object.entries(byProp)) {
    segs.sort((a, b) => a.at - b.at);
    let v: Value = segs[0].from !== undefined ? segs[0].from : (layer.props[prop] as Value);
    for (const seg of segs) {
      if (lt < seg.at) break;
      const from = seg.from !== undefined ? seg.from : v;
      v = lerp(from as Value, seg.to, easeAt(easeSpec(seg, c.tokens), lt - seg.at), c.tokens, theme);
    }
    out[prop] = resolve(v, c.tokens, theme);
  }
  if (layer.path?.length) Object.assign(out, pathAt(layer.path, lt));
  return out;
}

// A pointer path (Layer.path): the pointer rests at each stop until it is time to go to the next, then glides there
// on an ease-in-out curve (slow, fast, slow) and arrives at the stop's time, as a person moves a mouse to a control.
// A longer move takes a little longer (PATH_MIN to PATH_MAX seconds), but never more than 80 % of the gap between stops.
const PATH_MIN = 0.4,
  PATH_MAX = 0.8,
  PATH_PX_PER_S = 2400;
const inOutCubic = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);
export function pathAt(path: { at: number; x: number; y: number }[], t: number): { x: number; y: number } {
  if (t <= path[0].at) return { x: path[0].x, y: path[0].y };
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1],
      b = path[k];
    if (t >= b.at) continue;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const dur = Math.min(Math.max(PATH_MIN, Math.min(PATH_MAX, 0.3 + dist / PATH_PX_PER_S)), (b.at - a.at) * 0.8);
    const u = dur <= 0 ? 1 : Math.max(0, (t - (b.at - dur)) / dur);
    const e = inOutCubic(Math.min(1, u));
    return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e };
  }
  const last = path[path.length - 1];
  return { x: last.x, y: last.y };
}

// Which groups are on screen at absolute time t (the composition itself, groups[0], whenever t is in it), with their
// transition progress. A group with a transition comes in over the group before it among its siblings, which plays on
// under it for the transition's length past its own end. lt is the time since the group started.
export function groupsAt(c: Compiled, t: number): Live[] {
  const out: Live[] = [];
  const live = new Set<string>();
  for (const g of c.groups) {
    if (g.parent === null) {
      if (t >= 0 && t < Math.max(g.end, c.frames / c.meta.fps)) {
        live.add(g.id);
        out.push({ group: g, lt: t - g.start, pin: 1, inType: null, pout: 0, outType: null });
      }
      continue;
    }
    if (!live.has(g.parent)) continue;
    const sibs = c.groups[c.groups.findIndex((x) => x.id === g.parent)].children.filter((x) => x.group !== undefined).map((x) => x.group!);
    const i = sibs.indexOf(g.id);
    const next = i + 1 < sibs.length ? groupOf(c, sibs[i + 1]) : undefined;
    const tailEnd = next && next.transition && next.transition.type !== 'cut' ? next.start + (next.transition.dur || 0) : g.end;
    if (!(t >= g.start && t < tailEnd)) continue;
    const tr = g.transition && g.transition.type !== 'cut' && i > 0 ? g.transition : null;
    const pin = tr ? clamp((t - g.start) / (tr.dur || 0.001)) : 1;
    let pout = 0,
      outType: Live['outType'] = null;
    if (next && next.transition && next.transition.type !== 'cut' && t >= next.start) {
      pout = clamp((t - next.start) / (next.transition.dur || 0.001));
      outType = next.transition.type;
    }
    live.add(g.id);
    out.push({ group: g, lt: t - g.start, pin, inType: tr ? tr.type : null, pout, outType });
  }
  return out;
}

export const duration = (c: Compiled): number => c.frames / c.meta.fps;
