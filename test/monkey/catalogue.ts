// What a person or an agent can do to a composition, as a finite set: a few categories of operation, each with the
// state it needs (its precondition) and a small domain of values. The monkey test (test/monkey.test.ts) walks random
// sequences of enabled operations through the real registry, and checks the frame keys after each one; the same
// sequences feed the cold-render oracle and the model (docs/decisions/render-graph.md, "Operations as states and
// actions").
import { basename as base } from 'node:path';
import { cannotCollapse } from '../../core/collapse.ts';
import { PLACEMENT_PROPS } from '../../core/placement.ts';
import { propsOf, type PropType } from '../../core/props.ts';
import type { Doc, Layer } from '../../core/types.ts';
import { applyPatch, type PatchOp } from '../patch-json.ts';
import { DOMAIN, KINDS, valuesFor } from './domain.ts';
import * as fixture from './fixture.ts';
import { ASSET } from './asset-ops.ts';
import { CODE } from './code-ops.ts';
import { MORE } from './more-ops.ts';
import { PAST } from './past-ops.ts';
import { QUIET } from './quiet-ops.ts';
import { BUILD } from './build-ops.ts';
import { ELSEWHERE } from './elsewhere-ops.ts';
import { TIMELINE } from './timeline-ops.ts';

export { DOMAIN, KINDS };

export type Category =
  | 'property'
  | 'keyframe'
  | 'timing'
  | 'order'
  | 'composition'
  | 'media'
  | 'camera'
  | 'token'
  | 'film'
  | 'structure'
  | 'code'
  | 'more'
  | 'asset'
  | 'past'
  | 'quiet'
  | 'build'
  | 'elsewhere'
  | 'history';
export type Rand = () => number;
/** The project as the monkey sees it: every composition's document, the media table (library/media.json) and the files
 * under media/ (media/…), the bytes it can bring in by kind (base64), and whether it can undo and redo. */
export type State = {
  docs: Record<string, Doc>;
  table: Record<string, { path: string }>;
  files: string[];
  /** The project's own tokens (tokens.json), by ref ({brand.a}). */
  tokens: string[];
  /** The project's assets by name, with each one's kind (assets/<name>.json type). */
  assets: Record<string, string>;
  /** Bundles export_item wrote when the project was made, for import_item: a composition's and an asset's. */
  bundles: { composition: string; asset: string };
  /** The text of the other files a token can be used in (assets, templates): delete_token refuses one used there. */
  held: string;
  /** The last few changes since the project was made, newest first, with the elements each changed (history changes). */
  past: Past[];
  /** The files elements name that are gone (missing_media), as "media:<id>", or by a path where no file is. */
  missing: string[];
  variants: Record<FileKind, string[]>;
  undoable: number;
  redoable: number;
  /** Which step of the run this is (from 0). */
  step: number;
  /** What the library holds besides documents (row 13): notes (where each is), examples, conversations, folders,
   * linked codebases, documents and kept sites by id or name; the texts the compositions show, and the ones
   * locales/fr.json translates. */
  library: {
    notes: { id: string; composition?: string; on?: string }[];
    examples: string[];
    chats: string[];
    folders: string[];
    codebases: string[];
    documents: string[];
    sites: string[];
    texts: string[];
    strings: string[];
    /** The project's components, by tag (components/<tag>/). */
    components: string[];
  };
  /** Made with the project, outside it: another project (its id) to copy from and write back to, a package of the
   * chip (pack_component) and its versions on the Hub; a real video on disk at one of two places (none without
   * ffmpeg) with the bytes of two videos, and a web page whose look add_site keeps. */
  elsewhere: { upstream: string; package: string; hub: string[]; linked: string[]; videos: string[]; site: string };
  /** The videos moga.json links (link_reference), by their absolute paths. */
  references: string[];
};
export type Past = {
  id: string;
  units: { id: string; composition?: string; layer?: string; fields: { path: string; before?: unknown; after?: unknown }[] }[];
};
/** One composition the monkey acts in: its name and document. */
export type Scope = State & { name: string; doc: Doc };
export type Step = { op: string; input: Record<string, unknown> };
/** A step done to the files outside MOGA (op OUTSIDE): a file under media/ moved (`to`) or deleted (`to: null`), or a
 * file written again under its name (`write`, its bytes in base64), as an editor saves it. */
export const OUTSIDE = 'outside';
/** A step run in the other project (State.elsewhere.upstream): input is { op, input }. */
export const UPSTREAM = 'upstream';
export type Outside = { from: string; to: string | null } | { write: string; data: string };
export type Operation = {
  category: Category;
  name: string;
  /** The element kinds it acts on; none: the composition as a whole. */
  on?: readonly PropType[];
  enabled: (s: Scope, e?: Layer) => boolean;
  make: (s: Scope, e: Layer | undefined, r: Rand) => Step;
  /** A refusal it may meet and must, changing nothing (revert when a field it touched changed again since). */
  refused?: RegExp;
  /** It must not change a frame: the film's keys after it are the keys before (row 13). */
  silent?: true;
  /** A tool it needs on this computer (ffprobe reads a linked video): without it, it never runs. */
  needs?: 'ffmpeg';
};

export const pick = <T>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
/** A value other than the prop's current one, when the domain has one: setting a prop to what it is tests nothing. */
export const other = (r: Rand, xs: readonly unknown[], now: unknown) => {
  const rest = xs.filter((v) => JSON.stringify(v) !== JSON.stringify(now));
  return pick(r, rest.length ? rest : xs);
};

// audio (add_sound) is its own kind, which no operation draws: it has no picture to change
const OWN_KINDS: readonly string[] = ['composition', 'text', 'video', 'image', 'adjustment', 'code', 'html', 'component', 'audio'];
export const kindOf = (e: Layer): PropType =>
  e.type === 'composition' && Array.isArray(e.elements) ? 'group' : OWN_KINDS.includes(e.type ?? '') ? (e.type as PropType) : 'shape';
/** Every element of a document, those inside its inline groups too (edit_elements finds one by id at any depth). */
export const flat = (elements: readonly Layer[] = []): Layer[] => elements.flatMap((e) => [e, ...flat(e.elements)]);
/** The inline groups of a document (a composition element with its own elements). */
const groupsOf = (d: Doc) => flat(d.elements as Layer[]).filter((e) => kindOf(e) === 'group');
/** An id no element of the document has, from a pool. */
export const freeId = (d: Doc, pool: readonly string[]) => {
  const ids = new Set(flat(d.elements as Layer[]).map((e) => e.id));
  return pool.find((x) => !ids.has(x)) ?? pool[0] + '-' + ids.size;
};
/** Props the monkey can set on an element of this kind. */
export const settable = (kind: PropType) => propsOf(kind).filter((p) => valuesFor(kind, p));
/** Props whose keyframes it can set: numbers only, so a stop's value interpolates. */
const keyable = (kind: PropType) => settable(kind).filter((p) => valuesFor(kind, p)!.every((v) => typeof v === 'number'));
/** Of those, the ones this element takes: one sharing the outer space has no flat transform of its picture (a nested
 * composition keeps a resting x and y, where it stands in that space, but no track of them). */
export const own = (e: Layer, props: string[], keyed = false) => {
  // a line through depth (points) has its origin at x, y, z and no local box to anchor in
  const mine = e.props?.points ? props.filter((p) => p !== 'anchorX' && p !== 'anchorY') : props;
  return e.space === 'shared'
    ? mine.filter((p) => !(PLACEMENT_PROPS as readonly string[]).includes(p) || (!keyed && kindOf(e) === 'composition' && (p === 'x' || p === 'y')))
    : mine;
};

// ------------------------------------------------------------------ operations
export const edit = (s: Scope, e: Layer, change: Record<string, unknown>): Step => ({
  op: 'edit_elements',
  input: { composition: s.name, elements: [{ element: e.id, ...change }] },
});
export const EASES = ['linear', [0.4, 0, 0.2, 1], '{md.sys.motion.spring.standard.spatial.default}'];
const TIMES = [0, 0.25, 0.5, 1, 1.5];
/** A time in seconds: a number, or whole frames ("28f": use_template writes its times so). */
export const sec = (s: Scope, v: unknown) =>
  typeof v === 'number' ? v : typeof v === 'string' && /^\d+(\.\d+)?f$/.test(v) ? parseFloat(v) / Number(s.doc.meta!.fps) : 0;

// The film's length, and where an element ends in it, in seconds.
export const length = (s: Scope) => sec(s, s.doc.meta!.duration);
export const endOf = (s: Scope, e: Layer) => (e.end === undefined ? length(s) : sec(s, e.end));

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
const deletable = (s: Scope) => s.tokens.filter((ref) => replacements(s, ref).length || !(JSON.stringify(s.docs) + s.held).includes(ref));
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
export const free = (s: Scope) => NAMES.filter((n) => !(n in s.docs));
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
/** The kept site's pieces an html element can show, and one that is not there. */
export const SITE_PIECES = ['/sites/demo/html/piece.html', '/sites/demo/html/piece2.html', '/sites/demo/html/gone.html'];
const sources = (s: Scope, e: Layer) => {
  if (e.type === 'html') return SITE_PIECES.filter((p) => p !== e.props?.src);
  const kind: FileKind = e.type === 'video' ? 'video' : e.type === 'adjustment' ? 'lut' : 'image';
  return [
    ...s.files.filter((f) => kindOfFile(f) === kind).map((f) => '/' + f),
    ...Object.keys(s.table)
      .filter((id) => !s.table[id]!.path.endsWith('.js') && kindOfFile(s.table[id]!.path) === kind)
      .map((id) => 'media:' + id),
  ].filter((v) => v !== e.props?.[kind === 'lut' ? 'lut' : 'src']);
};

/** set_format with another size and frame rate. */
const format = (s: Scope, r: Rand): Step => {
  const size = other(r, SIZES, [s.doc.meta!.width, s.doc.meta!.height]) as number[];
  return { op: 'set_format', input: { composition: s.name, width: size[0], height: size[1], fps: other(r, FPS, s.doc.meta!.fps) } };
};
/** Another duration or background, through put_composition. */
const meta = (s: Scope, r: Rand): Step => {
  const prop = pick(r, ['duration', 'background'] as const);
  const value = other(r, prop === 'duration' ? DURATIONS : BACKGROUNDS, s.doc.meta![prop]);
  return patch(s, [{ op: 'add', path: `/meta/${prop}`, value }]);
};

/** The composition with a JSON Patch applied, written whole with put_composition. */
export const patch = (s: Scope, ops: unknown[]): Step => ({
  op: 'put_composition',
  input: { name: s.name, composition: applyPatch(s.doc, ops as PatchOp[]) },
});
/** The list an element is in (the document's, or its group's). */
const parentOf = (d: Doc, e: Layer): { list: Layer[]; group?: Layer } => {
  const top = (d.elements ?? []) as Layer[];
  if (top.some((x) => x.id === e.id)) return { list: top };
  const g = flat(top).find((x) => x.elements?.some((y) => y.id === e.id))!;
  return { list: g.elements!, group: g };
};
/** The other elements of its list that are not groups (what it can be a card of, or sit over). */
const siblings = (d: Doc, e: Layer) => parentOf(d, e).list.filter((x) => x.id !== e.id && kindOf(x) !== 'group' && !x.attach);
const cards = (d: Doc, e: Layer) => {
  const list = parentOf(d, e).list;
  return list.some((x) => x.card === e.id) ? [] : siblings(d, e).filter((x) => !x.card);
};
/** Whether an element is a part of a sequence: its group's, or the composition's own when it is not in a group. */
export const inSequence = (d: Doc, e: Layer) => {
  const { group } = parentOf(d, e);
  return group ? !!group.sequence : !!d.sequence;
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
  (endOf(s, e) - sec(s, e.start)) * Number(s.doc.meta!.fps) >= 1;

export const OPERATIONS: readonly Operation[] = [
  {
    category: 'property',
    name: 'set',
    on: KINDS,
    enabled: (_, e) => !!e && own(e, settable(kindOf(e))).length > 0,
    make: (s, e, r) => {
      const kind = kindOf(e!);
      const prop = pick(r, own(e!, settable(kind)));
      const now = e!.props?.[prop];
      const v = other(r, valuesFor(kind, prop)!, now);
      // where the transform box can, as it does: its place moved, scaled or turned on the frame at the element's start
      // (transform_elements, docs/decisions/timeline.md §7.19), a keyframe there when the value has keyframes
      if (typeof now === 'number' && typeof v === 'number' && now !== 0 && transformable(s, e!)) {
        const change =
          prop === 'x' || prop === 'y'
            ? { move: { x: prop === 'x' ? v - now : 0, y: prop === 'y' ? v - now : 0 } }
            : prop === 'scale'
              ? // as fitting to the frame writes it: the element's own change, by its id
                r() < 0.5
                ? { each: { [e!.id]: { scale: v / now } } }
                : { scale: v / now }
              : prop === 'rotate'
                ? { rotate: v - now }
                : null;
        if (change) return { op: 'transform_elements', input: { composition: s.name, elements: [e!.id], at: sec(s, e!.start), ...change } };
      }
      return edit(s, e!, { props: { [prop]: v } });
    },
  },
  {
    category: 'keyframe',
    name: 'set-track',
    on: KINDS,
    enabled: (_, e) => !!e && own(e, keyable(kindOf(e)), true).length > 0,
    // A prop's whole track as the Studio writes it: one to three stops, so adding, moving, re-easing and removing a
    // stop are each a change of the track.
    make: (s, e, r) => {
      const kind = kindOf(e!);
      const prop = pick(r, own(e!, keyable(kind), true));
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
  ...TIMELINE,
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
    enabled: (s) => s.name === ROOT && s.doc.elements!.length < 20 && Object.keys(s.docs).length > 1,
    make: (s, _, r) => {
      const id = freeId(s.doc, ['n1', 'n2', 'n3', 'n4', 'n5']);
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
    on: ['video', 'image', 'html'],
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
      // named by its id, or by a path no file is at (an asset saved by hand naming a file since moved)
      const f = src.startsWith('media:') ? s.table[src.slice('media:'.length)]!.path : src;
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
    // not in a composition that is a sequence itself (separate_compositions makes one): a part takes a dur
    enabled: (s) => !(s.doc as { sequence?: unknown }).sequence && (s.doc.elements ?? []).filter((e) => e.type === 'adjustment').length < 2,
    // An adjustment grades what is drawn before it: put among the elements, so some are graded and some not.
    make: (s, _, r) => {
      const look = s.files.filter((f) => kindOfFile(f) === 'lut');
      return {
        op: 'add_adjustment',
        input: {
          composition: s.name,
          id: freeId(s.doc, ['g1', 'g2', 'g3']),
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
      return patch(s, [{ op: 'add', path: `/meta/${prop}`, value }]);
    },
  },
  {
    category: 'structure',
    name: 'into',
    on: KINDS,
    // (not one tied to an element beside it: on a card or a card, attached or attached to; a move would leave it behind)
    enabled: (s, e) =>
      !!e &&
      kindOf(e) !== 'group' &&
      groupsOf(s.doc).length > 0 &&
      !e.card &&
      !e.attach &&
      !parentOf(s.doc, e).list.some((x) => x.card === e.id || x.attach?.to === e.id),
    // An element moved into an inline group or out to the top: its times now count from its new parent's start.
    make: (s, e, r) => {
      const to = pick(r, ['', ...groupsOf(s.doc).map((g) => g.id)]);
      // a part of a sequence takes a turn of dur
      const seq = groupsOf(s.doc).find((g) => g.id === to)?.sequence;
      return edit(s, e!, { into: to, ...(seq && !e!.dur ? { dur: 1 } : {}) });
    },
  },
  {
    category: 'structure',
    name: 'transition',
    // a group's, or a nested composition element's (two shots overlapping at a cut: the transition compositor)
    on: ['group', 'composition'],
    enabled: (_, e) => !!e,
    // How a group replaces the one before it: a type and how long, or none (a cut).
    make: (s, e, r) => {
      const t = pick(r, [
        null,
        { type: 'fade', dur: 0.5 },
        { type: 'push', dur: 0.75 },
        { type: 'iris', dur: 0.5 },
        { type: 'wipe', dur: 1 },
        { type: 'cube', dur: 0.5 },
      ]);
      const path = `/elements/${e!.id}/transition`;
      return patch(s, t ? [{ op: 'add', path, value: t }] : e!.transition ? [{ op: 'remove', path }] : [{ op: 'add', path, value: { type: 'cut' } }]);
    },
  },
  {
    category: 'structure',
    name: 'group-ground',
    on: ['group'],
    enabled: (_, e) => !!e,
    // A group's own ground, painted under its elements, or none.
    make: (s, e, r) => {
      const path = `/elements/${e!.id}/background`;
      const v = pick(r, [null, '#e0f7fa', '{md.sys.color.surface-container}']);
      return patch(s, v ? [{ op: 'add', path, value: v }] : e!.background ? [{ op: 'remove', path }] : [{ op: 'add', path, value: '#fff3e0' }]);
    },
  },
  {
    category: 'structure',
    name: 'space',
    on: ['group', 'composition'],
    // (a composition element only when its clock can be the outer one: it names a composition, at rate 1, not looping)
    enabled: (s, e) => !!e && (kindOf(e) === 'group' || e.space === 'shared' || !cannotCollapse(e, s.docs)),
    // shared: its elements join the outer composition's space (one depth order, the outer camera); flat: a frame of
    // its own.
    make: (s, e) => edit(s, e!, { space: e!.space === 'shared' ? 'flat' : 'shared' }),
  },
  {
    category: 'structure',
    name: 'card',
    on: KINDS,
    enabled: (s, e) => !!e && kindOf(e) !== 'group' && (!!e.card || cards(s.doc, e).length > 0),
    // Part of another element's card (it turns, travels and fades with it as one plane), or its own again. A card is
    // one element and those on it: never on an element that is on a card itself, nor for one others are on.
    make: (s, e, r) => edit(s, e!, { card: e!.card ? null : pick(r, cards(s.doc, e!)).id }),
  },
  {
    category: 'structure',
    name: 'sequence',
    on: ['group'],
    enabled: (_, e) => !!e,
    // A group's parts play one after another by their dur, or each at its own start and end again.
    // Made one, each part takes a turn of dur in the same patch (one with none would last no time).
    make: (s, e) =>
      patch(s, [
        { op: 'add', path: `/elements/${e!.id}/sequence`, value: !e!.sequence },
        ...(e!.sequence
          ? []
          : (e!.elements ?? []).filter((x) => x.dur === undefined && !x.attach).map((x) => ({ op: 'add', path: `/elements/${x.id}/dur`, value: 1 }))),
      ]),
  },
  {
    category: 'structure',
    name: 'dur',
    on: KINDS,
    enabled: (s, e) => !!e && inSequence(s.doc, e),
    // How long a part of a sequence lasts: the parts after it move.
    make: (s, e, r) => edit(s, e!, { dur: other(r, [0.5, 1, 1.5], e!.dur) }),
  },
  {
    category: 'structure',
    name: 'attach',
    on: KINDS,
    // (not one another part sits over: that one would sit over nothing)
    enabled: (s, e) => !!e && inSequence(s.doc, e) && siblings(s.doc, e).length > 0 && !parentOf(s.doc, e).list.some((x) => x.attach?.to === e.id),
    // Sits over another part (a caption over a shot) instead of taking a turn, or takes its turn again.
    make: (s, e, r) => {
      const path = `/elements/${e!.id}/attach`;
      return patch(
        s,
        e!.attach && r() < 0.5 ? [{ op: 'remove', path }] : [{ op: 'add', path, value: { to: pick(r, siblings(s.doc, e!)).id, at: pick(r, [0, 0.25, 0.5]) } }],
      );
    },
  },
  ...CODE,
  ...MORE,
  ...ASSET,
  ...PAST,
  ...QUIET,
  ...BUILD,
  ...ELSEWHERE,
  { category: 'history', name: 'undo', enabled: (s) => s.undoable > 0, make: () => ({ op: 'undo', input: {} }) },
  { category: 'history', name: 'redo', enabled: (s) => s.redoable > 0, make: () => ({ op: 'redo', input: {} }) },
];

const CATEGORIES = [...new Set(OPERATIONS.map((o) => o.category))];

/** One random enabled operation on a random element of a random composition. */
export function nextStep(state: State, r: Rand): { operation: Operation; element?: Layer; step: Step } {
  const scope = (name: string): Scope => ({ ...state, name, doc: state.docs[name]! });
  // Redo is there only right after an undo, and any other step takes it away: it gets a share of its own then.
  if (state.redoable && r() < 0.25) {
    const redo = OPERATIONS.find((o) => o.name === 'redo')!;
    return { operation: redo, step: redo.make(scope(ROOT), undefined, r) };
  }
  // Whether an operation can act anywhere now: on a composition, or on an element of one.
  const can = (o: Operation, s: Scope) => flat(s.doc.elements as Layer[]).filter((e) => o.on!.includes(kindOf(e)) && o.enabled(s, e));
  const names = (o: Operation) => Object.keys(state.docs).filter((n) => (o.on ? can(o, scope(n)).length > 0 : o.enabled(scope(n))));
  for (;;) {
    // A category first, then one of its operations that can act now: a category with many operations (media,
    // composition) does not crowd out one with few (token), so each gets its share of a short run, and an operation
    // that can act only now and then (relink, once a linked file has moved) is not drawn among many that cannot.
    const category = pick(r, CATEGORIES);
    const ready = OPERATIONS.filter((o) => o.category === category && names(o).length > 0);
    if (!ready.length) continue;
    const operation = pick(r, ready);
    // A composition among those it can act on (with an element it can work on, then one of those elements): one that
    // a single composition or element takes (stagger, a code element's param) is not crowded out as compositions come
    // and go. An element it is never enabled for (a part of a sequence, of a few) is not drawn and refused.
    const s = scope(pick(r, names(operation)));
    if (!operation.on) return { operation, step: operation.make(s, undefined, r) };
    const element = pick(r, can(operation, s));
    return { operation, element, step: operation.make(s, element, r) };
  }
}
