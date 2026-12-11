// What a person or an agent can do to a composition, as a finite set: a few categories of operation, each with the
// state it needs (its precondition) and a small domain of values. The monkey test (test/monkey.test.ts) walks random
// sequences of enabled operations through the real registry, and checks the frame keys after each one; the same
// sequences feed the cold-render oracle and the model (docs/decisions/render-graph.md, "Operations as states and
// actions").
import { propsOf, type PropType } from '../../core/props.ts';
import type { Doc, Layer } from '../../core/types.ts';
import * as fixture from './fixture.ts';

export type Category = 'property' | 'keyframe' | 'timing' | 'order' | 'composition' | 'media' | 'camera' | 'token' | 'film' | 'history';
export type Rand = () => number;
/** The project as the monkey sees it: every composition's document, the media table (library/media.json) and the files
 * under media/ (media/…), the bytes it can bring in by kind (base64), and whether it can undo and redo. */
export type State = {
  docs: Record<string, Doc>;
  table: Record<string, { path: string }>;
  files: string[];
  /** The project's own tokens (tokens.json), by ref ({brand.a}). */
  tokens: string[];
  /** The files elements name that are gone (missing_media), as "media:<id>". */
  missing: string[];
  variants: Record<FileKind, string[]>;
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
// A colour or size may name a token: a kit one, one the project sets (TOKENS), or one it has not made yet.
const colors = ['#ffc600', '#8000ff', '#223344', '{md.sys.color.primary}', '{brand.a}', '{brand.b}'];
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
  font: ['sans', 'serif', 'mono', '{font.display}'],
  fontSize: [10, 16, 24, '{size.title}'],
  fontWeight: [400, 700],
  color: ['#000000', '#ffffff', '{md.sys.color.on-surface}', '{brand.a}'],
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
  // an adjustment (opacity above)
  exposure: [0, 1, -1],
  contrast: [0, 0.5, -0.4],
  saturation: [1, 0, 1.8],
  temperature: [0, 0.7, -0.7],
  tint: [0, 0.6],
  curve: [
    [
      [0, 0],
      [1, 1],
    ],
    [
      [0, 0.2],
      [1, 0.8],
    ],
    [
      [0, 0],
      [0.5, 0.8],
      [1, 1],
    ],
  ],
  lut: { by: 'look' },
  lutMix: [1, 0.5, 0],
};
const values = (prop: string): readonly unknown[] | undefined => (Array.isArray(DOMAIN[prop]) ? (DOMAIN[prop] as readonly unknown[]) : undefined);
// `hold` is a text prop (later) and a nested composition's (a boolean): the composition's is generated here.
const valuesFor = (kind: PropType, prop: string) => (kind === 'composition' && prop === 'hold' ? [false, true] : values(prop));

/** The element kinds the monkey acts on so far. Every prop of each must be in DOMAIN. */
export const KINDS: readonly PropType[] = ['shape', 'text', 'composition', 'video', 'image', 'adjustment'];
const kindOf = (e: Layer): PropType =>
  e.type === 'composition' || e.type === 'text' || e.type === 'video' || e.type === 'image' || e.type === 'adjustment' ? e.type : 'shape';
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

// ------------------------------------------------------------------ tokens
/** Tokens the monkey sets: the project's own, and kit ones the project's value wins over. Each with its type and
 * values; a colour's dark value too. */
const TOKENS: Record<string, { type: string; values: readonly unknown[]; dark?: readonly unknown[] }> = {
  '{brand.a}': { type: 'color', values: ['#e53935', '#1e88e5'], dark: ['#ffcdd2', '#bbdefb'] },
  '{brand.b}': { type: 'color', values: ['#43a047', '{brand.a}'] },
  '{size.title}': { type: 'dimension', values: [14, 20] },
  '{font.display}': { type: 'fontFamily', values: ['Georgia', 'Courier New'] },
  '{md.sys.color.primary}': { type: 'color', values: ['#123456', '#c2185b'], dark: ['#89b4ff'] },
  '{md.sys.color.on-surface}': { type: 'color', values: ['#202020', '#5d4037'] },
};
/** Tokens of the same type that exist (the project's own, or the kit's) to put where a deleted one was used. */
const replacements = (s: Scope, ref: string) =>
  Object.keys(TOKENS).filter((x) => x !== ref && TOKENS[x]!.type === TOKENS[ref]?.type && (s.tokens.includes(x) || x.startsWith('{md.')));
/** The project's own tokens delete_token takes: one in use only with another to put in its place (else it is refused,
 * as it should be). */
const deletable = (s: Scope) => s.tokens.filter((ref) => replacements(s, ref).length || !JSON.stringify(s.docs).includes(ref));
const SEEDS = ['classic-blue', 'mist-purple', 'forest-green', 'warm-amber'];
const VARIANTS = ['tonal-spot', 'vibrant', 'expressive', 'fidelity'];

// ------------------------------------------------------------------ camera
/** A composition's camera props and their values (core/types.ts Camera): with a lens the composition is a depth space. */
const CAMERA: Record<string, readonly unknown[]> = {
  x: [48, 30, 70],
  y: [32, 20],
  zoom: [1, 1.5, 0.8],
  roll: [0, 12],
  z: [0, -60, 80],
  lens: [0, 200, 500],
  focus: [0, 20],
  aperture: [0, 3],
  motionBlur: [0, 180],
};
/** The camera, as edit_elements names it. */
const CAMERA_ELEMENT = { id: '@camera' } as Layer;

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
/** Colour looks the project starts with, under media/ (a 2×2×2 .cube each): one warms, one turns colours round. */
export const LUTS: Record<string, string> = {
  'luts/warm.cube': 'LUT_3D_SIZE 2\n0.2 0.05 0\n1 0.1 0\n0.2 0.9 0\n1 1 0.1\n0.2 0.05 0.8\n1 0.1 0.8\n0.3 1 0.8\n1 1 0.9\n',
  'luts/turn.cube': 'LUT_3D_SIZE 2\n0 0 0\n0 1 0\n0 0 1\n0 1 1\n1 0 0\n1 1 0\n1 0 1\n1 1 1\n',
};
export type FileKind = 'video' | 'image' | 'lut';
/** What a file is, by its extension. */
export const kindOfFile = (f: string): FileKind => (f.endsWith('.mp4') ? 'video' : f.endsWith('.cube') ? 'lut' : 'image');
const base = (f: string) => f.slice(f.lastIndexOf('/') + 1);
/** Names import brings a new file in under, and where it puts each (a colour look goes to media/luts/). */
const NEW = ['new.mp4', 'new.png', 'new.cube'];
const newAt = (n: string) => (kindOfFile(n) === 'lut' ? 'media/luts/' : 'media/') + n;
/** Where a file can go: a folder, or another name beside it (never over a file there). */
const destinations = (s: Scope, f: string) => {
  const ext = f.slice(f.lastIndexOf('.'));
  return [`media/sub/${base(f)}`, `media/${base(f).slice(0, -ext.length)}-b${ext}`, `media/sub/x${ext}`].filter((to) => to !== f && !s.files.includes(to));
};
/** What an element of a kind can show: a file under media/ by its path, or any file the table knows by its id (a missing
 * one too, which draws nothing), never what it shows now. */
const sources = (s: Scope, e: Layer) => {
  const kind: FileKind = e.type === 'video' ? 'video' : e.type === 'adjustment' ? 'lut' : 'image';
  return [
    ...s.files.filter((f) => kindOfFile(f) === kind).map((f) => '/' + f),
    ...Object.keys(s.table)
      .filter((id) => kindOfFile(s.table[id]!.path) === kind)
      .map((id) => 'media:' + id),
  ].filter((v) => v !== e.props?.[kind === 'lut' ? 'lut' : 'src']);
};

/** set_format with another size and frame rate. */
const format = (s: Scope, r: Rand): Step => {
  const size = other(r, SIZES, [s.doc.meta!.width, s.doc.meta!.height]) as number[];
  return { op: 'set_format', input: { composition: s.name, width: size[0], height: size[1], fps: other(r, FPS, s.doc.meta!.fps) } };
};
/** Another duration or background, through patch_composition. */
const meta = (s: Scope, r: Rand): Step => {
  const prop = pick(r, ['duration', 'background'] as const);
  const value = other(r, prop === 'duration' ? DURATIONS : BACKGROUNDS, s.doc.meta![prop]);
  return { op: 'patch_composition', input: { name: s.name, patch: [{ op: 'add', path: `/meta/${prop}`, value }] } };
};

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
    make: (s, _, r) => format(s, r),
  },
  {
    category: 'composition',
    name: 'meta',
    enabled: (s) => s.name !== ROOT,
    // Its length (where a nested element ends, when it plays its own length, loops or holds) and its background.
    make: (s, _, r) => meta(s, r),
  },
  {
    category: 'film',
    name: 'film-format',
    enabled: (s) => s.name === ROOT,
    // The film's own size and frame rate (row 5): every frame is another picture, and frame n another moment.
    make: (s, _, r) => format(s, r),
  },
  {
    category: 'film',
    name: 'film-meta',
    enabled: (s) => s.name === ROOT,
    // The film's length (how many frames it has) and its ground.
    make: (s, _, r) => meta(s, r),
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
    enabled: (s) => NEW.some((n) => !s.files.includes(newAt(n))),
    // A new file, which no element shows until `source` picks it.
    make: (s, _, r) => {
      const name = pick(
        r,
        NEW.filter((n) => !s.files.includes(newAt(n))),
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
  {
    category: 'property',
    name: 'look',
    on: ['adjustment'],
    enabled: (s, e) => !!e && sources(s, e).length > 0,
    // Which colour look the grade applies, by its path or its id (a missing one too).
    make: (s, e, r) => edit(s, e!, { props: { lut: pick(r, sources(s, e!)) } }),
  },
  {
    category: 'order',
    name: 'grade',
    enabled: (s) => (s.doc.elements ?? []).filter((e) => e.type === 'adjustment').length < 2,
    // An adjustment grades what is drawn before it: put among the elements, so some are graded and some not.
    make: (s, _, r) => {
      const ids = new Set((s.doc.elements ?? []).map((e) => e.id));
      const look = s.files.filter((f) => kindOfFile(f) === 'lut');
      return {
        op: 'add_adjustment',
        input: {
          composition: s.name,
          id: ['g1', 'g2', 'g3'].find((x) => !ids.has(x)),
          at: Math.floor(r() * ((s.doc.elements ?? []).length + 1)),
          ...pick(r, [{ exposure: 1 }, { saturation: 0 }, { temperature: 0.7, contrast: 0.5 }, ...(look.length ? [{ lut: pick(r, look) }] : [])]),
        },
      };
    },
  },
  {
    category: 'order',
    name: 'move-element',
    on: KINDS,
    enabled: (s, e) => !!e && s.doc.elements!.length > 1,
    // The same restack through move_element, as the Studio's layer menu does it.
    make: (s, e, r) => ({ op: 'move_element', input: { composition: s.name, element: e!.id, to: pick(r, ['front', 'forward', 'backward', 'back']) } }),
  },
  {
    category: 'camera',
    name: 'camera-set',
    enabled: () => true,
    // A composition's camera (`@camera`): a flat one pans, zooms, rolls and blurs; one with a lens makes a depth space
    // where z is distance.
    make: (s, _, r) => {
      const prop = pick(r, Object.keys(CAMERA));
      // focus follows an element of this composition ("@<id>"), or rests on a z
      const values = prop === 'focus' ? [...CAMERA.focus!, ...(s.doc.elements ?? []).slice(0, 2).map((e) => '@' + e.id)] : CAMERA[prop]!;
      return edit(s, CAMERA_ELEMENT, { props: { [prop]: other(r, values, s.doc.camera?.props?.[prop]) } });
    },
  },
  {
    category: 'camera',
    name: 'camera-track',
    enabled: () => true,
    make: (s, _, r) => {
      const prop = pick(
        r,
        Object.keys(CAMERA).filter((p) => CAMERA[p]!.every((v) => typeof v === 'number')),
      );
      const times = [...new Set(Array.from({ length: 1 + Math.floor(r() * 3) }, () => pick(r, TIMES)))].sort((a, b) => a - b);
      return edit(s, CAMERA_ELEMENT, { keyframes: { [prop]: times.map((t) => ({ t, v: pick(r, CAMERA[prop]!), ease: pick(r, EASES) })) } });
    },
  },
  {
    category: 'camera',
    name: 'camera-clear',
    enabled: (s) => !!s.doc.camera?.anim?.length,
    make: (s, _, r) => edit(s, CAMERA_ELEMENT, { keyframes: { [pick(r, s.doc.camera!.anim!).prop]: null } }),
  },
  {
    category: 'token',
    name: 'put-token',
    enabled: () => true,
    // A token made or changed: every element naming it, in any composition, draws its new value (a kit token's
    // project value wins over the kit's). A token naming another follows it.
    make: (_, __, r) => {
      const ref = pick(r, Object.keys(TOKENS));
      const t = TOKENS[ref]!;
      const dark = t.dark && r() < 0.5 ? { dark: pick(r, t.dark) } : {};
      return { op: 'put_token', input: { ref, type: t.type, value: pick(r, t.values), ...dark } };
    },
  },
  {
    category: 'token',
    name: 'delete-token',
    enabled: (s) => deletable(s).length > 0,
    // One of the project's own goes: its uses are rewritten to another token of its type, and a kit token falls back
    // to the kit's value.
    make: (s, _, r) => {
      const ref = pick(r, deletable(s));
      const instead = replacements(s, ref);
      return { op: 'delete_token', input: { ref, ...(instead.length ? { replace: pick(r, instead) } : {}) } };
    },
  },
  {
    category: 'token',
    name: 'scheme',
    enabled: () => true,
    // A composition's theme, colour seed or variant: which value each kit colour token has.
    make: (s, _, r) => {
      const prop = pick(r, ['theme', 'seed', 'variant'] as const);
      const value = other(r, prop === 'theme' ? ['light', 'dark'] : prop === 'seed' ? SEEDS : VARIANTS, s.doc.meta![prop]);
      return { op: 'patch_composition', input: { name: s.name, patch: [{ op: 'add', path: `/meta/${prop}`, value }] } };
    },
  },
  { category: 'history', name: 'undo', enabled: (s) => s.undoable > 0, make: () => ({ op: 'undo', input: {} }) },
  { category: 'history', name: 'redo', enabled: (s) => s.redoable > 0, make: () => ({ op: 'redo', input: {} }) },
];

const CATEGORIES = [...new Set(OPERATIONS.map((o) => o.category))];

/** One random enabled operation on a random element of a random composition. */
export function nextStep(state: State, r: Rand): { operation: Operation; element?: Layer; step: Step } {
  for (;;) {
    const name = pick(r, Object.keys(state.docs));
    const s: Scope = { ...state, name, doc: state.docs[name]! };
    const elements = (s.doc.elements ?? []) as Layer[];
    // A category first, then one of its operations: a category with many operations (media, composition) does not
    // crowd out one with few (token), so each gets its share of a short run.
    const category = pick(r, CATEGORIES);
    const operation = pick(
      r,
      OPERATIONS.filter((o) => o.category === category),
    );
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
