// What a person or an agent can do to a composition, as a finite set: a few categories of operation, each with the
// state it needs (its precondition) and a small domain of values. The monkey test (test/monkey.test.ts) walks random
// sequences of enabled operations through the real registry, and checks the frame keys after each one; the same
// sequences feed the cold-render oracle and the model (docs/decisions/render-graph.md, "Operations as states and
// actions").
import { propsOf, type PropType } from '../../core/props.ts';
import type { Doc, Layer } from '../../core/types.ts';
import * as fixture from './fixture.ts';

export type Category = 'property' | 'keyframe' | 'timing' | 'order' | 'composition' | 'media' | 'history';
export type Rand = () => number;
/** The project as the monkey sees it: every composition's document, the media table (library/media.json) and the files
 * under media/ (media/…), the bytes it can bring in by kind (base64), and whether it can undo and redo. */
export type State = {
  docs: Record<string, Doc>;
  table: Record<string, { path: string }>;
  files: string[];
  /** The files elements name that are gone (missing_media), as "media:<id>". */
  missing: string[];
  variants: Record<'video' | 'image', string[]>;
  undoable: number;
  redoable: number;
};
/** One composition the monkey acts in: its name and document. */
export type Scope = State & { name: string; doc: Doc };
export type Step = { op: string; input: Record<string, unknown> };
/** A step done to the files outside MOGA (op OUTSIDE): a file under media/ moved (`to`) or deleted (`to: null`). */
export const OUTSIDE = 'outside';
export type Outside = { from: string; to: string | null };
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
  src: { by: 'source' },
  volume: [1, 0.5],
  muted: [false, true],
  fadeIn: [0, 0.5],
  fadeOut: [0, 0.5],
};
const values = (prop: string): readonly unknown[] | undefined => (Array.isArray(DOMAIN[prop]) ? (DOMAIN[prop] as readonly unknown[]) : undefined);
// `hold` is a text prop (later) and a nested composition's (a boolean): the composition's is generated here.
const valuesFor = (kind: PropType, prop: string) => (kind === 'composition' && prop === 'hold' ? [false, true] : values(prop));

/** The element kinds the monkey acts on so far. Every prop of each must be in DOMAIN. */
export const KINDS: readonly PropType[] = ['shape', 'text', 'composition', 'video', 'image'];
const kindOf = (e: Layer): PropType => (e.type === 'composition' || e.type === 'text' || e.type === 'video' || e.type === 'image' ? e.type : 'shape');
/** Props the monkey can set on an element of this kind. */
export const settable = (kind: PropType) => propsOf(kind).filter((p) => valuesFor(kind, p));
/** An element's keyframes on its transform as the timeline names them ({ element, value, t }): each segment's start,
 * and its end where it runs from one stop to the next. */
const TRANSFORM = new Set(['x', 'y', 'scale', 'rotate', 'opacity']);
function placedKeys(e: Layer): { element: string; value: string; t: number }[] {
  const out = new Map<string, { element: string; value: string; t: number }>();
  for (const g of e.anim ?? []) {
    if (!TRANSFORM.has(g.prop) || typeof g.at !== 'number') continue;
    const ts = g.from !== undefined && typeof g.dur === 'number' ? [g.at, g.at + g.dur] : [g.at];
    for (const t of ts) out.set(`${g.prop}@${t}`, { element: e.id, value: g.prop, t: +t.toFixed(3) });
  }
  return [...out.values()];
}

/** A placed keyframe's value and ease, as its anim group holds them (at its start: from, at its end: to). */
function keyStop(e: Layer, k: { value: string; t: number }): { v: unknown; ease?: unknown } | null {
  for (const g of e.anim ?? []) {
    if (g.prop !== k.value || typeof g.at !== 'number') continue;
    if (+g.at.toFixed(3) === k.t && g.from !== undefined) return { v: g.from };
    const end = typeof g.dur === 'number' ? +(g.at + g.dur).toFixed(3) : +g.at.toFixed(3);
    if (end === k.t && g.to !== undefined) return { v: g.to, ...(g.ease !== undefined ? { ease: g.ease } : {}) };
  }
  return null;
}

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

/** The trims trim_elements takes on this element: an edge and a whole number of frames that keep it at least a frame
 * long, inside the composition's clock, and showing what its source has (timeline.md §3, I1). */
const trims = (s: Scope, e: Layer): ['head' | 'tail', string][] => {
  const fps = Number(s.doc.meta!.fps);
  const start = sec(e.start),
    end = endOf(s, e);
  const rate = Number(e.props?.rate ?? 1),
    at = Number(e.props?.in ?? 0);
  const plays = e.type === 'composition' || e.type === 'video';
  const nested = e.type === 'composition' ? s.docs[e.props?.composition as string] : undefined;
  const has = nested && !e.props?.loop && !e.props?.hold ? sec(nested.meta!.duration) : Infinity;
  const out: ['head' | 'tail', string][] = [];
  for (const k of [-1, 1, 2]) {
    const d = k / fps;
    if (start + d >= 0 && start + d <= end - 1 / fps && (!plays || at + d * rate >= 0)) out.push(['head', `${k}f`]);
    if (end + d >= start + 1 / fps && (k < 0 || at + (end + d - start) * rate <= has + 1e-9)) out.push(['tail', `${k}f`]);
  }
  return out;
};

/** The frames split_element can cut this element at ("<n>f" on the composition's clock), strictly inside it and
 * leaving both parts at least a quarter second (the shortest the timing entries keep): none for a composition nested
 * inline or a part of a sequence, which it refuses. */
const cuts = (s: Scope, e: Layer): string[] => {
  if (e.elements || s.doc.sequence) return [];
  const fps = Number(s.doc.meta!.fps);
  const from = Math.round(sec(e.start) * fps),
    to = Math.round(endOf(s, e) * fps);
  const least = Math.ceil(0.25 * fps);
  if (to - from < 2 * least) return [];
  return [...new Set([from + least, Math.round((from + to) / 2)])].map((f) => `${f}f`);
};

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
// ------------------------------------------------------------------ media
/** The files the project starts with, under media/: two videos and two pictures. */
export const MEDIA = ['clip.mp4', 'clip2.mp4', 'pic.png', 'pic2.png'] as const;
/** What a file is, by its extension. */
export const kindOfFile = (f: string): 'video' | 'image' => (f.endsWith('.mp4') ? 'video' : 'image');
const base = (f: string) => f.slice(f.lastIndexOf('/') + 1);
/** Where a file can go: a folder, or another name beside it (never over a file there). */
const destinations = (s: Scope, f: string) => {
  const ext = f.slice(f.lastIndexOf('.'));
  return [`media/sub/${base(f)}`, `media/${base(f).slice(0, -ext.length)}-b${ext}`, `media/sub/x${ext}`].filter((to) => to !== f && !s.files.includes(to));
};
/** What an element of a kind can show: a file under media/ by its path, or any file the table knows by its id (a missing
 * one too, which draws nothing), never what it shows now. */
const sources = (s: Scope, e: Layer) => {
  const kind = e.type === 'video' ? 'video' : 'image';
  return [
    ...s.files.filter((f) => kindOfFile(f) === kind).map((f) => '/' + f),
    ...Object.keys(s.table)
      .filter((id) => kindOfFile(s.table[id]!.path) === kind)
      .map((id) => 'media:' + id),
  ].filter((v) => v !== e.props?.src);
};

/** What the transform box offers to change: an element of the composition itself (not in a group), drawn at its start,
 * whose place no motion preset or path moves. */
const transformable = (s: Scope, e: Layer) =>
  !s.doc.sequence &&
  (s.doc.elements ?? []).includes(e) &&
  !e.elements &&
  !e.motion?.length &&
  !(e as { path?: unknown }).path &&
  typeof e.start !== 'string' &&
  (endOf(s, e) - sec(e.start)) * Number(s.doc.meta!.fps) >= 1;

export const OPERATIONS: readonly Operation[] = [
  {
    category: 'property',
    name: 'set',
    on: KINDS,
    enabled: (_, e) => !!e,
    make: (s, e, r) => {
      const kind = kindOf(e!);
      const prop = pick(r, settable(kind));
      const now = e!.props?.[prop];
      const v = other(r, valuesFor(kind, prop)!, now);
      // where the transform box can, as it does: its place moved, scaled or turned on the frame at the element's start
      // (transform_elements, docs/decisions/timeline.md §7.19), a keyframe there when the value has keyframes
      if (typeof now === 'number' && typeof v === 'number' && now !== 0 && transformable(s, e!)) {
        const change =
          prop === 'x' || prop === 'y'
            ? { move: { x: prop === 'x' ? v - now : 0, y: prop === 'y' ? v - now : 0 } }
            : prop === 'scale'
              ? { scale: v / now }
              : prop === 'rotate'
                ? { rotate: v - now }
                : null;
        if (change) return { op: 'transform_elements', input: { composition: s.name, elements: [e!.id], at: sec(e!.start), ...change } };
      }
      return edit(s, e!, { props: { [prop]: v } });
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
    category: 'keyframe',
    name: 'key-move',
    on: KINDS,
    enabled: (_, e) => !!e && !e.locked && placedKeys(e).length > 0,
    // Keyframes dragged on the timeline's keyframe rows (move_keyframes, now and then copy, or paste): one by a few frames either
    // way, never onto another of its value or earlier to before the element's start (which the operation refuses).
    make: (s, e, r) => {
      const k = pick(r, placedKeys(e!));
      const fps = s.doc.meta?.fps ?? 30;
      const others = placedKeys(e!)
        .filter((o) => o.value === k.value && o.t !== k.t)
        .map((o) => Math.round(o.t * fps));
      const ok = [-3, -1, 1, 2, 5].filter((by) => (by > 0 || Math.round(k.t * fps) + by >= 0) && !others.includes(Math.round(k.t * fps) + by));
      // now and then copied instead (Alt+drag): the one dragged from stays, so by 0 would land on it; or copied and
      // pasted that many frames over (paste_keyframes), its value and ease with it, over any keyframe there
      const how = pick(r, ['move', 'paste', 'copy'] as const);
      const by = ok.length ? pick(r, ok) : 1;
      if (how === 'paste') {
        const stop = keyStop(e!, k);
        const at = sec(e!.start) + (Math.round(k.t * fps) + Math.abs(by)) / fps;
        if (stop) return { op: 'paste_keyframes', input: { composition: s.name, keys: [{ ...k, t: 0, ...stop }], at } };
      }
      return { op: 'move_keyframes', input: { composition: s.name, keys: [k], by, ...(how === 'copy' ? { copy: true } : {}) } };
    },
  },
  {
    category: 'keyframe',
    name: 'key-delete',
    on: KINDS,
    enabled: (_, e) => !!e && !e.locked && placedKeys(e).length > 0,
    make: (s, e, r) => ({ op: 'delete_keyframes', input: { composition: s.name, keys: [pick(r, placedKeys(e!))] } }),
  },
  {
    category: 'keyframe',
    name: 'key-ease',
    on: KINDS,
    enabled: (_, e) => !!e && !e.locked && placedKeys(e).length > 0,
    // the timeline's floating toolbar over picked keyframes (ease_keyframes): one of its eases
    make: (s, e, r) => ({
      op: 'ease_keyframes',
      input: {
        composition: s.name,
        keys: [pick(r, placedKeys(e!))],
        ease: pick(r, ['linear', [0.2, 0, 0, 1], [0.3, 0, 1, 1], '{md.sys.motion.spring.standard.spatial.default}']),
      },
    }),
  },
  {
    category: 'timing',
    name: 'move',
    on: KINDS,
    enabled: (_, e) => !!e,
    make: (s, e, r) => {
      const shift = pick(r, [-0.5, -0.25, 0.25, 0.5]);
      // half the time as the timeline drags it (move_elements, whole frames), in a layer composition where nothing
      // stands in its way
      const by = Math.round(shift * Number(s.doc.meta!.fps));
      if (!s.doc.timeline && !e!.locked && sec(e!.start) + shift >= 0 && typeof e!.start !== 'string' && r() < 0.5)
        return { op: 'move_elements', input: { composition: s.name, elements: [e!.id], by } };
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
    name: 'trim',
    on: KINDS,
    enabled: (s, e) => !!e && !e.locked && (trims(s, e).length > 0 || cuts(s, e).length > 0),
    // As the timeline trims (trim_elements, docs/decisions/timeline.md §5): a whole number of frames, so it is exact at
    // any of the fixture's frame rates. Or, as B splits at the playhead (split_element), cut at a frame inside it.
    make: (s, e, r) => {
      // now and then it goes instead (delete_elements), while the composition keeps a few others
      if ((s.doc.elements ?? []).length > 3 && r() < 0.08) return { op: 'delete_elements', input: { composition: s.name, elements: [e!.id] } };
      const at = cuts(s, e!);
      if (at.length && (r() < 0.25 || !trims(s, e!).length)) return { op: 'split_element', input: { composition: s.name, element: e!.id, at: pick(r, at) } };
      const [edge, by] = pick(r, trims(s, e!));
      return { op: 'trim_elements', input: { composition: s.name, elements: [e!.id], edge, by } };
    },
  },
  {
    category: 'property',
    name: 'layer-switch',
    on: KINDS,
    enabled: (s, e) => !!e && !s.doc.timeline,
    // The timeline's layer row switches and label colour (set_layers, docs/decisions/timeline.md#row-header): each
    // turned to what it is not, so a step always changes something; off and solo change which frames show what. And its
    // group layer (#group-layer): a layer of the composition alone in a new one, or its group taken away; neither changes
    // a frame, and later moves, pastes and restacks must keep the members side by side (I9).
    make: (s, e, r) => {
      const k = pick(r, ['off', 'solo', 'muted', 'locked', 'label', 'group'] as const);
      if (k === 'group') {
        const top = s.doc.elements!;
        const g = e!.layer_group;
        if (g !== undefined && !top.some((x) => x.layer_group === g && x.locked)) return { op: 'ungroup_elements', input: { composition: s.name, group: g } };
        if (g === undefined && top.includes(e!) && !e!.locked) return { op: 'group_elements', input: { composition: s.name, elements: [e!.id] } };
      }
      const value = k === 'label' || k === 'group' ? (e!.label ? null : pick(r, ['teal', 'red', 'amber'])) : !e![k];
      return { op: 'set_layers', input: { composition: s.name, elements: [e!.id], [k === 'group' ? 'label' : k]: value } };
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
  {
    category: 'property',
    name: 'source',
    on: ['video', 'image'],
    enabled: (s, e) => !!e && sources(s, e).length > 0,
    // Which file the element shows, named by its path or by its id.
    make: (s, e, r) => edit(s, e!, { props: { src: pick(r, sources(s, e!)) } }),
  },
  {
    category: 'media',
    name: 'replace',
    enabled: (s) => s.files.length > 0,
    // A file replaced in place under its name, by other bytes of its kind (or the same bytes again).
    make: (s, _, r) => {
      const f = pick(r, s.files);
      return { op: 'import_file', input: { name: base(f), data: pick(r, s.variants[kindOfFile(f)]), replace: true } };
    },
  },
  {
    category: 'media',
    name: 'import',
    enabled: (s) => ['new.mp4', 'new.png'].some((n) => !s.files.includes('media/' + n)),
    // A new file, which no element shows until `source` picks it.
    make: (s, _, r) => {
      const name = pick(
        r,
        ['new.mp4', 'new.png'].filter((n) => !s.files.includes('media/' + n)),
      );
      return { op: 'import_file', input: { name, data: pick(r, s.variants[kindOfFile(name)]) } };
    },
  },
  {
    category: 'media',
    name: 'move',
    enabled: (s) => s.files.some((f) => destinations(s, f).length),
    // Renamed or filed in a folder by move_media: every element names it by its id, so each draws the same.
    make: (s, _, r) => {
      const f = pick(
        r,
        s.files.filter((x) => destinations(s, x).length),
      );
      const id = Object.keys(s.table).find((k) => s.table[k]!.path === f);
      return { op: 'move_media', input: { media: id && r() < 0.5 ? 'media:' + id : f, to: pick(r, destinations(s, f)) } };
    },
  },
  {
    category: 'media',
    name: 'stray',
    enabled: (s) => s.files.some((f) => destinations(s, f).length),
    // Moved outside MOGA: the project finds it again by its size and hash (ops/media-ids.ts).
    make: (s, _, r) => {
      const f = pick(
        r,
        s.files.filter((x) => destinations(s, x).length),
      );
      return { op: OUTSIDE, input: { from: f, to: pick(r, destinations(s, f)) } };
    },
  },
  {
    category: 'media',
    name: 'lose',
    enabled: (s) => s.files.length > 0,
    // Deleted outside MOGA: an element showing it draws nothing until it is relinked or imported again. Mostly a file
    // the table knows (one an element has named), so relink has something to do.
    make: (s, _, r) => {
      const known = s.files.filter((f) => Object.values(s.table).some((e) => e.path === f));
      return { op: OUTSIDE, input: { from: pick(r, known.length && r() < 0.8 ? known : s.files), to: null } };
    },
  },
  {
    category: 'media',
    name: 'relink',
    enabled: (s) => s.missing.length > 0,
    // A missing file pointed at other bytes of its kind: it keeps its id, so every element showing it shows them.
    make: (s, _, r) => {
      const src = pick(r, s.missing);
      const f = s.table[src.slice('media:'.length)]!.path;
      return { op: 'relink_media', input: { media: src, name: base(f), data: pick(r, s.variants[kindOfFile(f)]) } };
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
