// The space of what a MOGA 0.x composition (JSON) can hold, as dimensions a test enumerates and combines (#1345): the
// converter (engine/convert.ts) is checked over combinations of these, not over the sample projects.
//
// Every prop core/props.ts lists for an element type is a feature here, with a value that changes the picture, and
// what it needs to show (a stagger needs a split text). Each numeric prop also takes each way a value moves: an `anim`
// segment under every ease form core reads, a motion preset, a motion path. Element fields that are not props (idle,
// typing, card, fixed, motionBlur) are features too. Contexts are what holds the elements: the composition's frame
// rate and theme, a nested composition, a camera flat or in depth.
//
// A case is drawn from a seed, so a failure is reproduced by its seed alone. `pairwise` picks element feature sets
// until every two features an element type can carry have been together in at least one element.
import { COMMON_PROPS, TYPE_PROPS, propType } from '../core/props.ts';
import type { Ease, Layer, LayerType, Segment } from '../core/types.ts';

/** A small seeded generator (mulberry32): the same seed draws the same case. */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)]!,
    int: (a: number, b: number) => a + Math.floor(next() * (b - a + 1)),
  };
}

/** The element types a test draws (a rect is a shape with no path; shapes with a path are their own kinds below). */
export const TYPES = ['text', 'rect', 'path', 'star', 'line', 'image', 'video', 'audio', 'composition', 'code', 'html', 'component', 'adjustment'] as const;
export type Kind = (typeof TYPES)[number];

const TYPE_OF: Record<Kind, LayerType> = {
  text: 'text',
  rect: 'shape',
  path: 'shape',
  star: 'shape',
  line: 'shape',
  image: 'image',
  video: 'video',
  audio: 'audio',
  composition: 'composition',
  code: 'code',
  html: 'html',
  component: 'component',
  adjustment: 'adjustment',
};

/** What an element of each kind needs to draw anything at all: not a feature, the same in every variant. */
const BASE: Record<Kind, Record<string, unknown>> = {
  text: { text: 'Motion 动效', fontSize: 64, color: '#1b1d22' },
  rect: { w: 240, h: 140, fill: '#3366cc' },
  path: { w: 200, h: 160, d: 'M0 160 L100 0 L200 160 Z', fill: '#cc5533' },
  star: { w: 200, h: 200, kind: 'star', fill: '#ddaa22' },
  line: {
    points: [
      [-150, 40],
      [0, -60],
      [150, 40],
    ],
    stroke: '#228855',
    strokeWidth: 12,
  },
  image: { w: 240, h: 160, src: 'media/picture.png' },
  video: { w: 240, h: 136, src: 'media/clip.mp4' },
  audio: { src: 'media/tone.wav' },
  composition: { composition: 'inner', w: 320, h: 180 },
  code: {
    w: 240,
    h: 160,
    html: '<div style="width:100%;height:100%;background:#7744bb"></div>',
  },
  // a kept site's piece (spaceProject writes it): 480 wide, so w 240 scales it by a half; three blocks for a build
  html: { w: 240, h: 160, src: '/sites/space/html/piece.html' },
  component: { tag: 'space-dot', w: 200, h: 200 },
  adjustment: {},
};

/** A prop's value that changes the picture, and (for numbers) a second one an animation moves to. */
type Value = {
  set: unknown;
  to?: unknown;
  needs?: Record<string, unknown>;
  field?: false;
};
const V = (set: unknown, to?: unknown, needs?: Record<string, unknown>): Value => ({ set, to, needs });

/** For every prop core/props.ts lists, a value that shows (null: a prop that never changes a still picture, with why). */
export const VALUES: Record<string, Value | { none: string }> = {
  // common
  x: V(700, 900),
  y: V(420, 520),
  anchorX: V(0, 60),
  anchorY: V(0, 40),
  w: V(300, 360),
  h: V(200, 240),
  scale: V(1.4, 0.7),
  rotate: V(25, -40),
  tiltX: V(40, -30),
  tiltY: V(50, -35),
  opacity: V(0.5, 0.2),
  z: V(-300, 200),
  front: V(1, 0.5),
  blur: V(6, 12),
  // the clip box is in the container's pixels (its centre): over part of the element, as a clip is used
  clipX: V(600, 560, { clipY: 340, clipW: 160, clipH: 100 }),
  clipY: V(340, 380, { clipX: 600, clipW: 160, clipH: 100 }),
  clipW: V(160, 80, { clipX: 600, clipY: 340, clipH: 100 }),
  clipH: V(100, 50, { clipX: 600, clipY: 340, clipW: 160 }),
  clipR: V(24, 40, { clipX: 600, clipY: 340, clipW: 160, clipH: 100 }),
  // text
  text: V('Changed 改了'),
  font: V('Noto Serif SC'),
  fontSize: V(96, 40),
  fontWeight: V(300, 900),
  color: V('{md.sys.color.primary}', '#cc2233'),
  align: V('left'),
  wrap: V(true, undefined, { w: 220 }),
  letterSpacing: V(0.2, 0.05),
  typed: V(0.5, 1),
  caret: V(true),
  hold: V(true, undefined, { typed: 0.5 }),
  split: V('chars', undefined, { 'char:opacity': 0.3 }),
  stagger: V(0.12, undefined, { split: 'chars', 'char:opacity': 0.3 }),
  staggerFrom: V('center', undefined, {
    split: 'chars',
    'char:opacity': 0.3,
    stagger: 0.1,
  }),
  staggerEase: V('in(2)', undefined, {
    split: 'chars',
    'char:opacity': 0.3,
    stagger: 0.1,
  }),
  staggerSeed: V(7, undefined, {
    split: 'chars',
    'char:opacity': 0.3,
    stagger: 0.1,
    staggerFrom: 'random',
  }),
  // shape
  fill: V('{md.sys.color.tertiary}', '#22aa66'),
  stroke: V('#111111', '#ee3311', { strokeWidth: 6 }),
  strokeWidth: V(10, 20, { stroke: '#111111' }),
  radius: V(36, 8),
  shadow: V(true),
  d: V('M0 0 L200 80 L0 160 Z'),
  kind: V('ellipse'),
  sides: V(7, 4, { kind: 'polygon' }),
  inner: V(0.2, 0.7, { kind: 'star' }),
  draw: V(0.5, 1, { stroke: '#111111', strokeWidth: 8 }),
  drawStart: V(0.3, 0, { stroke: '#111111', strokeWidth: 8 }),
  points: V(
    [
      [-120, 0],
      [0, 80],
      [120, 0],
    ],
    undefined,
    { stroke: '#111111', strokeWidth: 8 },
  ),
  // media
  src: { none: 'what it shows: part of each kind (BASE)' },
  // a box of another shape than the picture, so how it fits shows
  fit: V('cover', undefined, { h: 260 }),
  in: V(0.5),
  start: V(0.3),
  rate: V(2),
  volume: V(0.3, 1),
  muted: V(true),
  fadeIn: V(0.4),
  fadeOut: V(0.4),
  // composition
  composition: { none: 'what it shows: part of the kind (BASE)' },
  loop: V(true),
  crop: V({ x: 40, y: 20, w: 160, h: 90 }),
  // code, html, component
  html: { none: 'what it shows: part of each kind (BASE)' },
  drive: V('clock'),
  seed: V(5),
  params: V({ k: 1 }),
  build: V(0.2),
  buildGap: V(0.3, undefined, { build: 0.2 }),
  tag: { none: 'what it shows: part of the kind (BASE)' },
  attrs: V({ tone: '#cc3366' }),
  // the test component's own props (space-dot, written by engine/space-check.ts): a colour and an animatable number
  'attr:tone': V('#cc3366', '#33aa66'),
  'attr:level': V(0.9, 0.2),
  // adjustment
  exposure: V(0.8, -0.5),
  contrast: V(0.4, -0.3),
  saturation: V(0.2, 1.6),
  temperature: V(0.5, -0.5),
  tint: V(0.4, -0.4),
  curve: V([
    [0, 0.1],
    [0.5, 0.7],
    [1, 0.9],
  ]),
  lut: V('media/warm.cube'),
  lutMix: V(0.5, 1, { lut: 'media/warm.cube' }),
};

/** A layer field that is not a prop, with what it is set to (and what it needs, by prop). */
const FIELDS: Record<string, { kinds: 'all' | Kind[]; set: (l: Layer) => void }> = {
  idle: { kinds: 'all', set: (l) => (l.idle = true) },
  fixed: { kinds: 'all', set: (l) => (l.fixed = true) },
  motionBlur: { kinds: 'all', set: (l) => (l.motionBlur = 180) },
  card: {
    kinds: ['text', 'rect', 'image', 'star'],
    set: (l) => (l.card = 'card-host'),
  },
  typing: { kinds: ['text'], set: (l) => (l.typing = { at: 0.1, cps: 12 }) },
  window: { kinds: 'all', set: (l) => ((l.start = 0.2), (l.end = 0.8)) },
};

/** The ease forms core reads (core/types.ts Ease), one of each. */
export const EASES: Record<string, Ease> = {
  token: '{md.sys.motion.spring.expressive.spatial.default}',
  spring: { stiffness: 170, damping: 0.6 },
  felt: { bounce: 0.3, dur: 0.6 },
  // core reads any spring; these are past what the TSX format accepts (a damping ratio of 18, a negative bounce)
  overdamped: { stiffness: 300, damping: 18 },
  'felt-under': { bounce: -0.3, dur: 0.6 },
  linear: { linear: 0.5 },
  bezier: { bezier: [0.3, 0, 0.2, 1], dur: 0.5 },
  named: 'outBack(1.4)',
};

/** How a numeric prop moves: still (just set), an anim segment under each ease, a motion preset; x and y also a path. */
export const MOVES = ['set', ...Object.keys(EASES).map((e) => `anim:${e}`), 'motion'] as const;

/** A motion preset every generated composition carries (core/types.ts MotionPreset): it moves the prop it names. */
export const presetFor = (prop: string, from: unknown, to: unknown) => ({
  role: 'emphasis' as const,
  steps: [{ prop, from, to, at: 0, dur: 0.5 }],
});

/** One thing an element can have: a prop set (still or moving one way) or a field. */
export type Feature = {
  name: string;
  prop?: string;
  move?: string;
  field?: string;
};

const isNum = (v: unknown) => typeof v === 'number';
const isColor = (p: string) => p === 'fill' || p === 'stroke' || p === 'color';

/** The props core says a kind has (common + its type's), the ones that draw nothing still left out. */
export function propsOfKind(kind: Kind): string[] {
  const t = propType(TYPE_OF[kind]);
  const own = TYPE_PROPS[t];
  // an audio element has no box
  const common = kind === 'audio' || kind === 'adjustment' ? (kind === 'adjustment' ? ['opacity'] : []) : [...COMMON_PROPS];
  const attrs = kind === 'component' ? ['attr:tone', 'attr:level'] : [];
  return [...common, ...own, ...attrs].filter((p) => {
    const v = VALUES[p];
    return v && !('none' in v);
  });
}

/** Every feature a kind can have: each prop still, each animatable one moving every way, each field. */
export function featuresOf(kind: Kind): Feature[] {
  const out: Feature[] = [];
  for (const prop of propsOfKind(kind)) {
    const v = VALUES[prop] as Value;
    out.push({ name: `${prop}`, prop, move: 'set' });
    if (v.to !== undefined && (isNum(v.set) || isColor(prop))) for (const m of MOVES.slice(1)) out.push({ name: `${prop}~${m}`, prop, move: m });
  }
  if (kind !== 'audio' && kind !== 'adjustment') out.push({ name: 'x~path', prop: 'x', move: 'path' });
  for (const [f, d] of Object.entries(FIELDS))
    if (d.kinds === 'all' || d.kinds.includes(kind)) if (kind !== 'audio' || f === 'window') out.push({ name: `@${f}`, field: f });
  return out;
}

/** Two features that write the same prop cannot be on one element. */
const clash = (a: Feature, b: Feature) =>
  (a.prop && a.prop === b.prop) ||
  (a.name === '@typing' && /^(typed|caret|hold|split|stagger)/.test(b.name)) ||
  (b.name === '@typing' && /^(typed|caret|hold|split|stagger)/.test(a.name));

/** An element of `kind` with `features`, placed at the centre of a 1280 × 720 frame. */
export function element(id: string, kind: Kind, features: Feature[]): Layer {
  const l: Layer = {
    id,
    type: TYPE_OF[kind],
    props: {
      x: 640,
      y: 360,
      ...(structuredClone(BASE[kind]) as Layer['props']),
    },
  };
  const anim: Segment[] = [];
  const motion: { use: string; at?: number }[] = [];
  for (const f of features) {
    if (f.field) {
      FIELDS[f.field]!.set(l);
      continue;
    }
    const prop = f.prop!;
    const v = VALUES[prop] as Value;
    // what it needs, unless another feature sets or moves that prop itself
    for (const [k, nv] of Object.entries(v.needs ?? {})) if (!features.some((g) => g.prop === k)) (l.props as Record<string, unknown>)[k] ??= nv as never;
    if (f.move === 'set') (l.props as Record<string, unknown>)[prop] = structuredClone(v.set);
    else if (f.move === 'path')
      l.path = [
        { at: 0, x: 500, y: 300 },
        { at: 0.5, x: 700, y: 420 },
        { at: 1, x: 820, y: 360 },
      ];
    else if (f.move === 'motion') motion.push({ use: `move-${prop}`, at: 0.1 });
    else
      anim.push({
        prop,
        from: v.set as never,
        to: v.to as never,
        at: 0.1,
        dur: 0.6,
        ease: EASES[f.move!.slice(5)],
      });
  }
  if (anim.length) l.anim = anim;
  if (motion.length) l.motion = motion;
  return l;
}

/** The motion presets a composition needs for its elements' `motion` uses. */
export function presetsFor(els: Layer[]) {
  const out: Record<string, ReturnType<typeof presetFor>> = {};
  for (const l of els)
    for (const u of l.motion ?? []) {
      const prop = u.use.replace(/^move-/, '');
      const v = VALUES[prop] as Value;
      out[u.use] = presetFor(prop, v.set, v.to);
    }
  return out;
}

/** Where a case's elements are: the composition's frame rate and theme, and what holds them. */
export const CONTEXTS = {
  fps: [30, 24, 60, 29.97],
  theme: ['light', 'dark'],
  holder: ['top', 'nested', 'camera', 'depth'],
} as const;
export type Context = {
  fps: number;
  theme: 'light' | 'dark';
  holder: (typeof CONTEXTS.holder)[number];
};

/** One element under test and its features; `variants` drop one feature each, for the differential check. */
export type Probe = { id: string; kind: Kind; features: Feature[] };

/** What a feature is about: its prop, or its field. Two features about the same thing cannot share an element. */
const about = (f: Feature) => f.prop ?? `@${f.field}`;

/**
 * Feature sets for each kind such that every two things an element can carry (props and fields) are together on at
 * least one element (pairwise coverage), each in a way of moving drawn at random; every way of moving is covered alone
 * by the single features. Drawn greedily from a seed: each set adds what covers the most pairs still open.
 */
export function pairwise(kind: Kind, seed: number, size = 6): Feature[][] {
  const fs = featuresOf(kind);
  const r = rng(seed);
  const groups = new Map<string, Feature[]>();
  for (const f of fs) groups.set(about(f), [...(groups.get(about(f)) ?? []), f]);
  const names = [...groups.keys()];
  const typing = (n: string) => /^(typed|caret|hold|split|stagger)/.test(n);
  const clashes = (a: string, b: string) => (a === '@typing' && typing(b)) || (b === '@typing' && typing(a));
  const key = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const open = new Set<string>();
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) if (!clashes(names[i]!, names[j]!)) open.add(key(names[i]!, names[j]!));
  const sets: Feature[][] = [];
  while (open.size) {
    const first = [...open][r.int(0, open.size - 1)]!;
    const set = first.split('|');
    while (set.length < size) {
      let best: string | null = null,
        gain = 0;
      for (const n of names) {
        if (set.includes(n) || set.some((s) => clashes(s, n))) continue;
        const g = set.filter((s) => open.has(key(s, n))).length + r.next() * 0.5;
        if (g > gain) {
          gain = g;
          best = n;
        }
      }
      if (!best || gain < 1) break;
      set.push(best);
    }
    for (let i = 0; i < set.length; i++) for (let j = i + 1; j < set.length; j++) open.delete(key(set[i]!, set[j]!));
    sets.push(set.map((n) => r.pick(groups.get(n)!)));
  }
  return sets;
}

/** Random feature sets, `n` of them for a kind, from a seed. */
export function random(kind: Kind, seed: number, n: number, size = 5): Feature[][] {
  const fs = featuresOf(kind);
  const r = rng(seed);
  return Array.from({ length: n }, () => {
    const set: Feature[] = [];
    for (let tries = 0; set.length < size && tries < 50; tries++) {
      const f = r.pick(fs);
      if (!set.includes(f) && !set.some((s) => clash(s, f))) set.push(f);
    }
    return set;
  });
}
