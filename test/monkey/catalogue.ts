// What a person or an agent can do to a composition, as a finite set: a few categories of operation, each with the
// state it needs (its precondition) and a small domain of values. The monkey test (test/monkey.test.ts) walks random
// sequences of enabled operations through the real registry, and checks the frame keys after each one; the same
// sequences feed the cold-render oracle and the model (docs/decisions/render-graph.md, "Operations as states and
// actions").
import { propsOf, type PropType } from '../../core/props.ts';
import type { Doc, Layer } from '../../core/types.ts';
import * as fixture from './fixture.ts';

export type Category = 'property' | 'keyframe' | 'timing' | 'order' | 'composition' | 'history';
export type Rand = () => number;
/** The project as the monkey sees it: every composition's document, and how far it can undo and redo. */
export type State = { docs: Record<string, Doc>; undoable: number; redoable: number };
/** One composition the monkey acts in: its name and document. */
export type Scope = State & { name: string; doc: Doc };
export type Step = { op: string; input: Record<string, unknown> };
export type Operation = {
  category: Category;
  name: string;
  /** The element kinds it acts on; none: the composition as a whole. */
  on?: readonly PropType[];
  enabled: (s: Scope, e?: Layer) => boolean;
  make: (s: Scope, e: Layer | undefined, r: Rand) => Step;
};

export const pick = <T>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
/** A value other than the prop's current one, when the domain has one: setting a prop to what it is tests nothing. */
const other = (r: Rand, xs: readonly unknown[], now: unknown) => {
  const rest = xs.filter((v) => JSON.stringify(v) !== JSON.stringify(now));
  return pick(r, rest.length ? rest : xs);
};

// ------------------------------------------------------------------ property values
/** A prop's values for the monkey, the operation that makes them (when they depend on the project), or why it has none
 * yet. Every prop of every kind in KINDS must be listed here (test/monkey.test.ts): a new prop without an entry fails
 * the catalogue test. */
type Domain = readonly unknown[] | { by: string } | { later: string };
const colors = ['#ffc600', '#8000ff', '#223344', '{md.sys.color.primary}'];
export const DOMAIN: Record<string, Domain> = {
  x: [10, 32, 48, 70],
  y: [12, 32, 50],
  anchorX: [0, 5, 10],
  anchorY: [0, 4, 8],
  w: [12, 20, 40],
  h: [8, 12, 24],
  scale: [0.5, 1, 1.5],
  rotate: [0, 30, 90],
  tiltX: [0, 25],
  tiltY: [0, 40],
  opacity: [0, 0.4, 1],
  z: [0, 20, -10],
  front: [0, 1],
  blur: [0, 2],
  clipX: [0, 0.2],
  clipY: [0, 0.3],
  clipW: [1, 0.5],
  clipH: [1, 0.6],
  clipR: [0, 4],
  // shape
  fill: colors,
  stroke: ['#000000', '#ff0000'],
  strokeWidth: [0, 2],
  radius: [0, 6],
  shadow: [null, '0 2px 6px rgba(0,0,0,0.4)'],
  d: { later: 'a path needs its own generator (valid SVG within the box)' },
  kind: { later: 'polygon and star kinds need sides and inner together' },
  sides: { later: 'with kind' },
  inner: { later: 'with kind' },
  draw: [1, 0.5],
  drawStart: [0, 0.25],
  points: { later: 'depth lines need a lens camera fixture' },
  // text
  text: ['A', 'Hi', 'MOGA'],
  font: ['sans', 'serif', 'mono'],
  fontSize: [10, 16, 24],
  fontWeight: [400, 700],
  color: ['#000000', '#ffffff', '{md.sys.color.on-surface}'],
  align: ['left', 'center', 'right'],
  wrap: { later: 'wrapping needs a box narrower than the text' },
  letterSpacing: [0, 2],
  typed: [1, 0.5],
  caret: [false, true],
  hold: { later: 'text hold and composition hold share the name; text hold needs typed' },
  split: { later: 'split text units need char: props' },
  stagger: { later: 'with split' },
  staggerFrom: { later: 'with split' },
  staggerEase: { later: 'with split' },
  staggerSeed: { later: 'with split' },
  // a nested composition
  composition: { by: 'switch' },
  in: [0, 0.5, 1],
  start: [0, 0.25, 0.5],
  rate: [1, 0.5, 2],
  loop: [false, true],
  fit: ['cover', 'contain'],
  crop: { later: 'crop rectangles need their own generator' },
  // a video (in, start, rate and fit above)
  src: { later: 'replacing media needs a second file and the media operations' },
  volume: [1, 0.5],
  muted: [false, true],
  fadeIn: [0, 0.5],
  fadeOut: [0, 0.5],
};
const values = (prop: string): readonly unknown[] | undefined => (Array.isArray(DOMAIN[prop]) ? (DOMAIN[prop] as readonly unknown[]) : undefined);
// `hold` is a text prop (later) and a nested composition's (a boolean): the composition's is generated here.
const valuesFor = (kind: PropType, prop: string) => (kind === 'composition' && prop === 'hold' ? [false, true] : values(prop));

/** The element kinds the monkey acts on so far. Every prop of each must be in DOMAIN. */
export const KINDS: readonly PropType[] = ['shape', 'text', 'composition', 'video'];
const kindOf = (e: Layer): PropType => (e.type === 'composition' || e.type === 'text' || e.type === 'video' ? e.type : 'shape');
/** Props the monkey can set on an element of this kind. */
export const settable = (kind: PropType) => propsOf(kind).filter((p) => valuesFor(kind, p));
/** Props whose keyframes it can set: numbers only, so a stop's value interpolates. */
const keyable = (kind: PropType) => settable(kind).filter((p) => valuesFor(kind, p)!.every((v) => typeof v === 'number'));

// ------------------------------------------------------------------ operations
const edit = (s: Scope, e: Layer, change: Record<string, unknown>): Step => ({
  op: 'edit_elements',
  input: { composition: s.name, elements: [{ element: e.id, ...change }] },
});
const EASES = ['linear', [0.4, 0, 0.2, 1], '{md.sys.motion.spring.standard.spatial.default}'];
const TIMES = [0, 0.25, 0.5, 1, 1.5];
const sec = (v: unknown) => (typeof v === 'number' ? v : 0);

// The film's length, and where an element ends in it, in seconds.
const length = (s: Scope) => sec(s.doc.meta!.duration);
const endOf = (s: Scope, e: Layer) => (e.end === undefined ? length(s) : sec(e.end));

// ------------------------------------------------------------------ compositions
/** The composition the oracles render; every other one is nested in it, or not shown at all. */
export const ROOT = 'film';
/** Every name a nested composition can have: rename and create take a free one, so the project never grows past them. */
export const NAMES = ['child', 'other', 'shot', 'card'] as const;
const SIZES = [
  [96, 64],
  [64, 48],
  [40, 40],
];
const FPS = [4, 8, 2];
const DURATIONS = [2, 3, 4, 6];
const BACKGROUNDS = ['transparent', '#cce0ff', '{md.sys.color.surface}'];
const free = (s: Scope) => NAMES.filter((n) => !(n in s.docs));
/** The compositions `name` nests, directly or through others (a name no document has nests nothing). */
const nestedIn = (docs: Record<string, Doc>, name: string, seen = new Set<string>()): Set<string> => {
  for (const e of (docs[name]?.elements ?? []) as Layer[]) {
    const c = e.type === 'composition' ? (e.props?.composition as string | undefined) : undefined;
    if (c && !seen.has(c)) nestedIn(docs, c, seen.add(c));
  }
  return seen;
};
/** The compositions an element of `s` showing a composition can switch to: not the one it shows, not its own, and
 * none that nests its own (a composition cannot nest itself, directly or through others). */
const nestable = (s: Scope, e: Layer) =>
  Object.keys(s.docs).filter((n) => n !== ROOT && n !== s.name && n !== e.props?.composition && !nestedIn(s.docs, n).has(s.name));
export const OPERATIONS: readonly Operation[] = [
  {
    category: 'property',
    name: 'set',
    on: KINDS,
    enabled: (_, e) => !!e,
    make: (s, e, r) => {
      const kind = kindOf(e!);
      const prop = pick(r, settable(kind));
      return edit(s, e!, { props: { [prop]: other(r, valuesFor(kind, prop)!, e!.props?.[prop]) } });
    },
  },
  {
    category: 'keyframe',
    name: 'set-track',
    on: KINDS,
    enabled: (_, e) => !!e,
    // A prop's whole track as the Studio writes it: one to three stops, so adding, moving, re-easing and removing a
    // stop are each a change of the track.
    make: (s, e, r) => {
      const kind = kindOf(e!);
      const prop = pick(r, keyable(kind));
      const times = [...new Set(Array.from({ length: 1 + Math.floor(r() * 3) }, () => pick(r, TIMES)))].sort((a, b) => a - b);
      return edit(s, e!, { keyframes: { [prop]: times.map((t) => ({ t, v: pick(r, valuesFor(kind, prop)!), ease: pick(r, EASES) })) } });
    },
  },
  {
    category: 'keyframe',
    name: 'clear-track',
    on: KINDS,
    enabled: (_, e) => !!e?.anim?.length,
    make: (s, e, r) => edit(s, e!, { keyframes: { [pick(r, e!.anim!).prop]: null } }),
  },
  {
    category: 'timing',
    name: 'move',
    on: KINDS,
    enabled: (_, e) => !!e,
    make: (s, e, r) => {
      const shift = pick(r, [-0.5, -0.25, 0.25, 0.5]);
      const start = Math.max(0, sec(e!.start) + shift);
      const end = Math.min(length(s), endOf(s, e!) + (start - sec(e!.start)));
      return edit(s, e!, { start, end: Math.max(start + 0.25, end) });
    },
  },
  {
    category: 'timing',
    name: 'trim-start',
    on: KINDS,
    enabled: (_, e) => !!e,
    // As the Studio trims (studio/features/crop-trim.tsx saveTrim): a nested composition's or a video's `in` moves by
    // as much.
    make: (s, e, r) => {
      const end = endOf(s, e!);
      const start = Math.min(end - 0.25, Math.max(0, sec(e!.start) + pick(r, [-0.25, 0.25, 0.5])));
      const change: Record<string, unknown> = { start };
      if (e!.type === 'composition' || e!.type === 'video') {
        const rate = Number(e!.props?.rate ?? 1);
        change.props = { in: Math.max(0, Number(e!.props?.in ?? 0) + (start - sec(e!.start)) * rate) };
      }
      return edit(s, e!, change);
    },
  },
  {
    category: 'timing',
    name: 'trim-end',
    on: KINDS,
    enabled: (_, e) => !!e,
    make: (s, e, r) => {
      const end = endOf(s, e!);
      return edit(s, e!, { end: Math.min(length(s), Math.max(sec(e!.start) + 0.25, end + pick(r, [-0.5, -0.25, 0.25]))) });
    },
  },
  {
    category: 'timing',
    name: 'retime',
    on: ['composition', 'video'],
    enabled: (_, e) => !!e,
    // What maps the element's time to its source's (core.ts nestedTime): set picks one prop of some thirty, so these
    // would come up once in a thousand steps.
    make: (s, e, r) => {
      const props = e!.type === 'composition' ? ['in', 'rate', 'loop', 'hold'] : ['in', 'rate'];
      const prop = pick(r, props);
      return edit(s, e!, { props: { [prop]: other(r, valuesFor(kindOf(e!), prop)!, e!.props?.[prop]) } });
    },
  },
  {
    category: 'order',
    name: 'restack',
    on: KINDS,
    enabled: (s, e) => !!e && s.doc.elements!.length > 1,
    make: (s, e, r) => edit(s, e!, { order: pick(r, ['front', 'forward', 'backward', 'back']) }),
  },
  {
    category: 'property',
    name: 'switch',
    on: ['composition'],
    enabled: (s, e) => !!e && nestable(s, e).length > 0,
    // Which composition the element shows: any other one of the project it can nest (never one that nests it).
    make: (s, e, r) => edit(s, e!, { props: { composition: pick(r, nestable(s, e!)) } }),
  },
  {
    category: 'composition',
    name: 'format',
    enabled: (s) => s.name !== ROOT,
    // A nested composition's size and frame rate: its box keeps its size, so its picture is fitted again, and its
    // frames are counted at the new rate.
    make: (s, _, r) => {
      const size = other(r, SIZES, [s.doc.meta!.width, s.doc.meta!.height]) as number[];
      return { op: 'set_format', input: { composition: s.name, width: size[0], height: size[1], fps: other(r, FPS, s.doc.meta!.fps) } };
    },
  },
  {
    category: 'composition',
    name: 'meta',
    enabled: (s) => s.name !== ROOT,
    // Its length (where a nested element ends, when it plays its own length, loops or holds) and its background.
    make: (s, _, r) => {
      const prop = pick(r, ['duration', 'background'] as const);
      const value = other(r, prop === 'duration' ? DURATIONS : BACKGROUNDS, s.doc.meta![prop]);
      return { op: 'patch_composition', input: { name: s.name, patch: [{ op: 'add', path: `/meta/${prop}`, value }] } };
    },
  },
  {
    category: 'composition',
    name: 'rename',
    enabled: (s) => s.name !== ROOT && free(s).length > 0,
    // Everything that nests it follows (ops/registry.ts rename): the film draws the same.
    make: (s, _, r) => ({ op: 'rename', input: { kind: 'composition', from: s.name, to: pick(r, free(s)) } }),
  },
  {
    category: 'composition',
    name: 'delete',
    enabled: (s) => s.name !== ROOT,
    // An element that nests it is left naming nothing and draws nothing.
    make: (s) => ({ op: 'delete_composition', input: { name: s.name } }),
  },
  {
    category: 'composition',
    name: 'create',
    enabled: (s) => free(s).length > 0,
    // A composition under a free name: a deleted one comes back, or one no element names yet.
    make: (s, _, r) => ({ op: 'put_composition', input: { name: pick(r, free(s)), composition: pick(r, [fixture.child, fixture.other]) } }),
  },
  {
    category: 'composition',
    name: 'nest',
    enabled: (s) => s.name === ROOT && s.doc.elements!.length < 8 && Object.keys(s.docs).length > 1,
    make: (s, _, r) => {
      const ids = new Set((s.doc.elements ?? []).map((e) => e.id));
      const id = ['n1', 'n2', 'n3', 'n4', 'n5'].find((x) => !ids.has(x)) ?? 'n' + ids.size;
      const nested = pick(
        r,
        Object.keys(s.docs).filter((n) => n !== ROOT),
      );
      const at = { start: pick(r, [0, 0.5, 1]), x: pick(r, DOMAIN.x as number[]), y: pick(r, DOMAIN.y as number[]) };
      return { op: 'nest_composition', input: { composition: s.name, nested, id, ...at, ...pick(r, [{}, { w: 40, h: 24, fit: 'cover' }]) } };
    },
  },
  { category: 'history', name: 'undo', enabled: (s) => s.undoable > 0, make: () => ({ op: 'undo', input: {} }) },
  { category: 'history', name: 'redo', enabled: (s) => s.redoable > 0, make: () => ({ op: 'redo', input: {} }) },
];

/** One random enabled operation on a random element of a random composition. */
export function nextStep(state: State, r: Rand): { operation: Operation; element?: Layer; step: Step } {
  for (;;) {
    const name = pick(r, Object.keys(state.docs));
    const s: Scope = { ...state, name, doc: state.docs[name]! };
    const elements = (s.doc.elements ?? []) as Layer[];
    const operation = pick(r, OPERATIONS);
    const element = operation.on
      ? pick(
          r,
          elements.filter((e) => operation.on!.includes(kindOf(e))),
        )
      : undefined;
    if ((operation.on && !element) || !operation.enabled(s, element)) continue;
    return { operation, element, step: operation.make(s, element, r) };
  }
}
