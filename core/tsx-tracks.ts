// The editing of a track composition written in TSX (docs/decisions/timeline.md §3 to §5; tsx-format.md#tracks): its
// `<Track>`s, bottom first, each holding its clips in the order they play, and what overwrite, insert and ripple do to
// them. Every change here is made of the timeline's own tree edits (core/tsx-time.ts: move, trim, split; core/tsx-edits.ts:
// add, delete, move, rename), so a clip moved or cut keeps what it shows at each time exactly as a move or a trim does.
// Times are counted in whole frames of the composition, as the engine counts `track/overlap`. Kept here, after every
// change (timeline.md §3): every clip on a track (I4), no two clips of a track overlap (I5), a ripple or an insert keeps
// the order of what it moves and leaves a `sync={false}` track alone unless it is the one edited (I6), and nothing on a
// `locked` track changes (I7). A refusal throws with why, in words the Studio shows as they are. Pure:
// ops/registry/tsx-tracks.ts reads the file and writes the tree this answers.
import { editTree } from './tsx-edits.ts';
import { isFolder, isTrackTree, numberOf, timeEdit, type TimeEdit } from './tsx-time.ts';
import { swapAt } from './tsx-attr.ts';
import { freeId, type TsxEl, type TsxTree } from './tsx-tree.ts';
import { valueOf } from './tsx-values.ts';
import type { AttrWritten } from './tsx-attr.ts';
import { coded, refused } from './error-code.ts';

/** A clip on a track, from its first frame to the frame after its last, on the composition's clock. */
/** `locked`: the element itself is locked (set_layers), whatever its track. */
export type Clip = { id: string; track: string; from: number; to: number; locked?: boolean };
/** A track, numbered from the bottom (track 1 is the main track), with its clips in time order. */
export type Lane = { id: string; number: number; locked: boolean; sync: boolean; clips: Clip[] };

/** What sits in a track and is never drawn, so it has no place in time on it. */
const UNTIMED = new Set(['Note', 'Section', 'Marker']);

export { isTrackTree } from './tsx-time.ts';

/** Refuses a camera, a null or an adjustment (`what`) in a track composition: those are a layer composition's tools,
 * and a track composition is for cutting, in fixed 2D (docs/decisions/timeline.md, two kinds of composition; the
 * compiler says `track/compositing` of one already there). */
export function layerOnly(tree: TsxTree, what: string) {
  if (isTrackTree(tree))
    throw new Error(
      `${what} is for a layer composition: a track composition is for cutting, in fixed 2D. Make a layer composition with it and nest that on a track`,
    );
}

/** The layer switches an element drawn on the clock may carry, as attributes of their own names
 * (docs/decisions/tsx-format.md#switches): four switches and a label colour. */
export const LAYER_SWITCHES = ['off', 'solo', 'muted', 'locked', 'label'] as const;

/** What a text keeps as its own: its words, its clock, its name, its switches, the layer it is parented to and its matte. The rest
 * is its look: what apply_look copies (ops/registry/apply-look.ts), add_captions keeps when it makes captions again,
 * and a text added on a track takes from the one before it (ops/registry/tsx-add.ts). */
export const OWN = new Set<string>(['text', 'start', 'duration', 'speed', 'offset', 'time', 'name', 'parent', 'matte', 'matteMode', ...LAYER_SWITCHES]);

/** A switch as written: `{true}` or `{false}`, undefined when left out or written another way. */
export function switchOf(el: TsxEl, name: string): boolean | undefined {
  const src = el.attrs[name];
  if (src === undefined) return undefined;
  const v = valueOf(src);
  return v.kind === 'switch' ? v.on : undefined;
}

export const fpsOf = (tree: TsxTree) => numberOf(tree.root[0]!, 'fps') ?? 30;

/** The ids from a clip down to what carries its time, the clip's own first. A clip mostly carries its own; a nested
 * composition put on a track is a wrapping (engine/convert-core.ts `composition`: its box, its fit, a crop, then the
 * clock that plays it) of groups with no time of their own around the one element that has one. That element's start
 * and duration are the clip's, as a folder's span is what it holds (core/tsx-time.ts windowOf), and the timeline moves,
 * trims and cuts it there. What else the wrapping holds (a mask's shape, a shadow) has no time and stays as it is. */
function clockPath(clip: TsxEl): TsxEl[] {
  if (clip.tag !== 'Group' || !isFolder(clip)) return [clip];
  const timed: TsxEl[][] = [];
  const walk = (e: TsxEl, at: TsxEl[]) => {
    for (const c of e.children) {
      if (UNTIMED.has(c.tag)) continue;
      if (c.attrs.start !== undefined || c.attrs.duration !== undefined) timed.push([...at, c]);
      else if (c.tag === 'Group') walk(c, [...at, c]);
    }
  };
  walk(clip, [clip]);
  return timed.length === 1 ? timed[0]! : [clip];
}

/** What carries a clip's time (`clockPath`). */
const clockOf = (clip: TsxEl) => clockPath(clip).at(-1)!;

/** Where a clip is on its track, in frames; null when its start or duration is written as something other than a
 * number (an expression), which only the compiler works out. */
export function clipSpan(tree: TsxTree, c: TsxEl): { from: number; to: number } | null {
  const fps = fpsOf(tree);
  const fr = (s: number) => Math.round(s * fps + 1e-9);
  const clock = clockOf(c);
  const s = numberOf(clock, 'start');
  const d = numberOf(clock, 'duration');
  if (s === null || d === null) return null;
  const length = numberOf(tree.root[0]!, 'duration');
  const end = typeof length === 'number' ? fr(length) : Infinity;
  return { from: fr(s ?? 0), to: d === undefined ? end : fr((s ?? 0) + d) };
}

/** The track composition's tracks, bottom first, with their clips in frames. */
export function lanes(tree: TsxTree): Lane[] {
  const root = tree.root[0]!;
  return root.children
    .filter((t) => t.tag === 'Track')
    .map((t, k) => ({
      id: t.id,
      number: k + 1,
      locked: switchOf(t, 'locked') === true,
      sync: switchOf(t, 'sync') !== false,
      clips: t.children
        .filter((c) => !UNTIMED.has(c.tag))
        .map((c) => {
          const span = clipSpan(tree, c);
          if (!span) throw unreadTime(c);
          return { id: c.id, track: t.id, ...span, ...(switchOf(c, 'locked') === true ? { locked: true } : {}) };
        })
        .sort((a, b) => a.from - b.from),
    }));
}

/** The refusal for a clip whose time is not a plain number. */
export const unreadTime = (c: TsxEl) => coded('timeline/time_written', { id: c.id }, `\`${c.id}\`'s start or duration is not a number: change it in the file`);

/** How a person reads a track: its number, then its id. */
export const trackName = (l: Pick<Lane, 'number' | 'id'>) => `track ${l.number} (\`${l.id}\`)`;

/** The track by id, or a refusal that lists them. */
export function laneOf(ls: Lane[], id: string): Lane {
  const l = ls.find((x) => x.id === id);
  if (!l) throw coded('timeline/track_missing', { track: id }, `no track \`${id}\` (tracks: ${ls.map((x) => x.id).join(', ') || 'none'})`);
  return l;
}

/** The clip an element's name stands for, and its track; refused for what is not straight on a track. */
export function clipOf(tree: TsxTree, name: string): { clip: Clip; lane: Lane } {
  const ls = lanes(tree);
  const id = name.split('/').at(-1)!;
  const track = name.includes('/') ? name.split('/').at(-2) : undefined;
  const hits = ls.flatMap((l) => l.clips.filter((c) => c.id === id && (track === undefined || c.track === track)).map((clip) => ({ clip, lane: l })));
  if (hits.length === 1) return hits[0]!;
  if (hits.length > 1) throw coded('input/invalid', {}, `\`${id}\` is on ${hits.map((h) => trackName(h.lane)).join(' and ')}: name it as <track>/${id}`);
  throw coded('element/missing', { id: name }, `\`${name}\` is not a clip on a track: a track composition's timeline edits the clips its tracks hold`);
}

/** Refuses a timing edit of an element that is locked itself (set_layers locked), as the JSON timeline operations do
 * (#1844): moving, trimming, slipping, cutting or taking it out. Its values may still be set. */
export function elementUnlocked(el: TsxEl): void {
  if (switchOf(el, 'locked') === true) throw coded('element/locked', { id: el.id }, `\`${el.id}\` is locked: unlock it first (set_layers locked false)`);
}

/** Refuses a change to `clip` when it or its track is locked (I7), or, with no clip, any change to what is on the track. */
export function unlocked(lane: Lane, clip?: Clip, what = 'it'): void {
  if (clip?.locked)
    throw coded('element/locked', { id: clip.id }, `\`${clip.id}\` is locked, and ${what} would change it: unlock it first (set_layers locked false)`);
  if (!lane.locked) return;
  if (clip)
    throw coded(
      'element/on_locked_track',
      { id: clip.id, n: lane.number },
      `\`${clip.id}\` is on ${trackName(lane)}, which is locked, and ${what} would change it: unlock the track first (set_track locked false)`,
    );
  throw coded('track/locked', { n: lane.number }, `${trackName(lane)} is locked: unlock it first (set_track locked false)`);
}

/** Every id in the composition, so a new clip's is unique in it (I2). */
export function idsIn(tree: TsxTree): Set<string> {
  const out = new Set<string>();
  const walk = (els: TsxEl[]) => {
    for (const e of els) {
      out.add(e.id);
      walk(e.children);
    }
  };
  walk(tree.root[0]?.children ?? []);
  return out;
}

/** The next free id for a part of `id` (a part of a part counts on from the first: a-2 gives a-3), as a split names it. */
export function partId(id: string, taken: Set<string>): string {
  const stem = id.replace(/-\d+$/, '');
  let n = 2;
  while (taken.has(`${stem}-${n}`)) n++;
  return `${stem}-${n}`;
}

const pathOf = (tree: TsxTree, c: Pick<Clip, 'id' | 'track'>) => `${tree.root[0]!.id}/${c.track}/${c.id}`;
const elOf = (tree: TsxTree, c: Pick<Clip, 'id' | 'track'>) =>
  tree.root[0]!.children.find((t) => t.tag === 'Track' && t.id === c.track)?.children.find((x) => x.id === c.id);
/** The path of what carries a clip's time (`clockPath`). */
const clockAt = (tree: TsxTree, c: Pick<Clip, 'id' | 'track'>) => {
  const el = elOf(tree, c);
  return [
    pathOf(tree, c),
    ...(el
      ? clockPath(el)
          .slice(1)
          .map((e) => e.id)
      : []),
  ].join('/');
};
/** A timeline edit of a clip made at its clock; a refusal names the clip, as a person knows it. */
function stepAt(tree: TsxTree, c: Pick<Clip, 'id' | 'track'>, e: (at: string) => TimeEdit): TsxTree {
  const at = clockAt(tree, c);
  const w = timeEdit(tree, e(at));
  if (w.ok || at === pathOf(tree, c)) return done(w);
  throw refused({ ...w, why: w.why.replaceAll(`\`${at.split('/').at(-1)}\``, `\`${c.id}\``) });
}
const done = (w: AttrWritten): TsxTree => {
  if (!w.ok) throw refused(w);
  return w.tree;
};

/** A clip moved along time by `by` frames, its keyframes with it. */
export function moveClip(tree: TsxTree, c: Pick<Clip, 'id' | 'track'>, by: number): TsxTree {
  return by ? stepAt(tree, c, (at) => ({ edit: 'move', elements: [at], by: by / fpsOf(tree) })) : tree;
}

/** A clip's edge moved by `by` frames, as a trim does: a head trim keeps what it shows at its time. */
export function trimClip(tree: TsxTree, c: Pick<Clip, 'id' | 'track'>, edge: 'head' | 'tail', by: number): TsxTree {
  return by ? stepAt(tree, c, (at) => ({ edit: 'trim', elements: [at], edge, by: by / fpsOf(tree) })) : tree;
}

/** A clip cut in two at frame `at`, the part after it a new clip (id partId) right after it on its track. A wrapped
 * clip (`clockPath`) is cut at its clock, and the part after it is a copy of the wrapping that holds the clock's second
 * part, under the clock's own id, as the first holds the first. */
export function cutClip(tree: TsxTree, c: Pick<Clip, 'id' | 'track'>, at: number): { tree: TsxTree; part: string } {
  const part = partId(c.id, idsIn(tree));
  const inner = clockAt(tree, c);
  const cut = stepAt(tree, c, (el) => ({ edit: 'split', element: el, at: at / fpsOf(tree), id: part }));
  if (inner === pathOf(tree, c)) return { tree: cut, part };
  const ids = inner.split('/').slice(3);
  const clock = ids.at(-1)!;
  // down the wrapping to the clock's group, which keeps the first part (`tail` false) or the second, named as the clock
  const keep = (e: TsxEl, rest: string[], tail: boolean): TsxEl =>
    rest.length === 1
      ? {
          ...e,
          children: e.children.flatMap((x) => (x.id === part ? (tail ? [{ ...x, id: clock }] : []) : x.id === clock ? (tail ? [] : [x]) : [x])),
        }
      : { ...e, children: e.children.map((x) => (x.id === rest[0] ? keep(x, rest.slice(1), tail) : x)) };
  const root = swapAt(cut.root, [cut.root[0]!.id, c.track], (t) => ({
    ...t,
    children: t.children.flatMap((x) => (x.id === c.id ? [keep(x, ids, false), { ...keep(x, ids, true), id: part }] : [x])),
  }));
  return { tree: { ...cut, root }, part };
}

/** A clip put on another track, at the end of what it holds (`inOrder` puts it in its place). */
export function onTrack(tree: TsxTree, c: Pick<Clip, 'id' | 'track'>, track: string): TsxTree {
  if (c.track === track) return tree;
  return done(editTree(tree, { edit: 'move', element: pathOf(tree, c), to: `${tree.root[0]!.id}/${track}` }));
}

/** Each track's clips written in the order they play (what is never drawn keeps its place among them), as the file
 * keeps them (`track/order`). */
export function inOrder(tree: TsxTree): TsxTree {
  const start = (c: TsxEl) => {
    const s = numberOf(clockOf(c), 'start');
    return typeof s === 'number' ? s : 0;
  };
  const root = tree.root[0]!;
  let changed = false;
  const children = root.children.map((t) => {
    if (t.tag !== 'Track') return t;
    const places = t.children.flatMap((c, k) => (UNTIMED.has(c.tag) ? [] : [k]));
    const sorted = places.map((k) => t.children[k]!).sort((a, b) => start(a) - start(b));
    if (sorted.every((c, j) => c === t.children[places[j]!])) return t;
    changed = true;
    const next = [...t.children];
    places.forEach((k, j) => (next[k] = sorted[j]!));
    return { ...t, children: next };
  });
  return changed ? { ...tree, root: [{ ...root, children }] } : tree;
}

/** Where two clips of a track overlap (I5), in words, or null. */
export function overlapIn(tree: TsxTree): string | null {
  for (const l of lanes(tree)) {
    let last: Clip | null = null;
    for (const c of l.clips) {
      if (last && c.from < last.to) return `\`${last.id}\` and \`${c.id}\` would overlap on ${trackName(l)}`;
      if (!last || c.to > last.to) last = c;
    }
  }
  return null;
}

/** Whether a track is free over [from, to), but for the clips named. */
export const freeOver = (l: Lane, from: number, to: number, but: Set<string> = new Set()) =>
  l.clips.every((c) => but.has(c.id) || c.to <= from || c.from >= to);

export type Landed = { tree: TsxTree; removed: string[]; changed: string[] };

/** Overwrite: what lies on `track` over [from, to), but `but`, is taken out: what it covers whole goes, what it covers
 * in part is trimmed, what it covers in the middle is cut in two (the part after it a new clip; `split` pairs each clip
 * cut with that part). */
export function takeOut(tree: TsxTree, track: string, from: number, to: number, but: Set<string>): Landed & { split: [string, string][] } {
  const lane = laneOf(lanes(tree), track);
  let t = tree;
  const removed: string[] = [];
  const changed: string[] = [];
  const split: [string, string][] = [];
  for (const x of lane.clips.filter((c) => !but.has(c.id) && c.from < to && c.to > from)) {
    unlocked(lane, x, 'the overwrite');
    if (x.from >= from && x.to <= to) {
      t = done(editTree(t, { edit: 'delete', elements: [pathOf(t, x)] }));
      removed.push(x.id);
      continue;
    }
    let end = x.to;
    if (x.from < from && x.to > to) {
      const cut = cutClip(t, x, to);
      t = cut.tree;
      changed.push(cut.part);
      split.push([x.id, cut.part]);
      end = to;
    }
    t = x.from < from ? trimClip(t, x, 'tail', from - end) : trimClip(t, x, 'head', to - x.from);
    changed.push(x.id);
  }
  return { tree: t, removed, changed, split };
}

/** The tracks a ripple or an insert on `track` moves: its own, and every other that syncs (I6). */
export const moves = (l: Lane, track: string) => l.id === track || l.sync;

/** Insert: on `track` and every track that syncs, what is at or after frame `at` (but `but`) goes `by` frames later; a
 * clip `at` falls inside is cut there and its second part goes. */
export function pushFrom(tree: TsxTree, track: string, at: number, by: number, but: Set<string>): Landed {
  let t = tree;
  const changed: string[] = [];
  for (const l of lanes(tree).filter((x) => moves(x, track)))
    for (const x of l.clips.filter((c) => !but.has(c.id) && c.to > at)) {
      unlocked(l, x, 'the insert');
      if (x.from < at) {
        const cut = cutClip(t, x, at);
        t = moveClip(cut.tree, { id: cut.part, track: x.track }, by);
        changed.push(x.id, cut.part);
      } else {
        t = moveClip(t, x, by);
        changed.push(x.id);
      }
    }
  return { tree: t, removed: [], changed };
}

/** Ripple: on `track` and every track that syncs, what starts at or after frame `at` (but `but`) moves by `by` frames,
 * closing (negative) or opening a gap. Closing it is refused where something that stays on a track that moves sits in
 * the gap: what moves would pass it, so the order in time on that track would change (I6), or run into it (I5). */
export function shiftAfter(tree: TsxTree, track: string, at: number, by: number, but: Set<string>): Landed {
  let t = tree;
  const changed: string[] = [];
  for (const l of lanes(tree).filter((x) => moves(x, track))) {
    const moving = l.clips.filter((c) => !but.has(c.id) && c.from >= at);
    const staying = l.clips.filter((c) => !but.has(c.id) && c.from < at);
    for (const x of moving) {
      unlocked(l, x, 'the ripple');
      if (x.from + by < 0) throw coded('timeline/before_zero', { id: x.id }, `the ripple would move \`${x.id}\` before the composition`);
      const last = staying.reduce<Clip | null>((m, c) => (!m || c.to > m.to ? c : m), null);
      if (by < 0 && last && x.from + by < last.to)
        throw coded(
          'timeline/ripple_blocked',
          { id: x.id, blocker: last.id, track: String(l.number) },
          `the ripple would move \`${x.id}\` past \`${last.id}\` on ${trackName(l)}: move \`${last.id}\` out of the gap, or turn off that track's sync`,
        );
      t = moveClip(t, x, by);
      changed.push(x.id);
    }
  }
  return { tree: t, removed: [], changed };
}

/** Where a new track goes among the composition's children, for it to be the `at`-th track from the bottom. */
function trackPlace(tree: TsxTree, at: number): number {
  const kids = tree.root[0]!.children;
  const places = kids.flatMap((c, k) => (c.tag === 'Track' ? [k] : []));
  if (at < places.length) return places[at]!;
  return places.length ? places.at(-1)! + 1 : kids.length;
}

/** A free id for a new track: `<stem><n>` from the number it would have up. */
export function trackId(tree: TsxTree, stem: 'v' | 'a'): string {
  const taken = idsIn(tree);
  let n = lanes(tree).length + 1;
  while (taken.has(`${stem}${n}`)) n++;
  return `${stem}${n}`;
}

/** A new empty track, the `at`-th from the bottom (0: under every track; the number of tracks: on top). */
export function addTrack(tree: TsxTree, at: number, id: string): TsxTree {
  const n = lanes(tree).length;
  if (!Number.isInteger(at) || at < 0 || at > n) throw new Error(`at ${at} is not a place among ${n} tracks: 0 to ${n}`);
  if (idsIn(tree).has(id)) throw new Error(`\`${id}\` is taken in the composition`);
  return done(editTree(tree, { edit: 'add', parent: tree.root[0]!.id, element: { tag: 'Track', id }, at: trackPlace(tree, at) }));
}

/** A track moved to be the `to`-th from the bottom, with what is on it. */
export function moveTrack(tree: TsxTree, track: string, to: number): TsxTree {
  const ls = lanes(tree);
  laneOf(ls, track);
  if (!Number.isInteger(to) || to < 0 || to >= ls.length) throw new Error(`to ${to} is not a place among ${ls.length} tracks: 0 to ${ls.length - 1}`);
  const root = tree.root[0]!;
  const others = root.children.filter((c) => c.id !== track);
  const places = others.flatMap((c, k) => (c.tag === 'Track' ? [k] : []));
  const at = to < places.length ? places[to]! : places.at(-1)! + 1;
  return done(editTree(tree, { edit: 'move', element: `${root.id}/${track}`, to: root.id, at }));
}

/** The track below `of` (bottom first) nearest it that is unlocked and free over [from, to), else a new one put right
 * under it (separate_audio). */
export function trackBelow(tree: TsxTree, of: string, from: number, to: number): { tree: TsxTree; track: string; added?: string } {
  const ls = lanes(tree);
  const k = ls.findIndex((l) => l.id === of);
  for (let j = k - 1; j >= 0; j--) if (!ls[j]!.locked && freeOver(ls[j]!, from, to)) return { tree, track: ls[j]!.id };
  const id = trackId(tree, 'a');
  return { tree: addTrack(tree, k, id), track: id, added: id };
}

/** The track at or above `from` (bottom first) nearest it that is unlocked and free for a clip over [from, to), else a
 * new one on top (a paste with free, an add): nothing is covered. */
export function trackUp(tree: TsxTree, track: string, from: number, to: number, but: Set<string>): { tree: TsxTree; track: string; added?: string } {
  const ls = lanes(tree);
  const k = ls.findIndex((l) => l.id === track);
  for (let j = Math.max(0, k); j < ls.length; j++) if (!ls[j]!.locked && freeOver(ls[j]!, from, to, but)) return { tree, track: ls[j]!.id };
  const id = trackId(tree, 'v');
  return { tree: addTrack(tree, ls.length, id), track: id, added: id };
}

/** How a clip lands where it is put on `track`: over what lies there (overwrite), pushing it on (insert), up to a free
 * track (free), or nowhere but a free stretch (neither: the overlap check refuses it). Answers where it ended up. */
export function land(tree: TsxTree, clip: string, track: string, how: 'overwrite' | 'insert' | 'free' | null): Landed & { track: string; added?: string } {
  const c = laneOf(lanes(tree), track).clips.find((x) => x.id === clip)!;
  const me = new Set([clip]);
  if (how === 'overwrite') return { ...takeOut(tree, track, c.from, c.to, me), track };
  if (how === 'insert') return { ...pushFrom(tree, track, c.from, c.to - c.from, me), track };
  if (how === 'free') {
    const up = trackUp(tree, track, c.from, c.to, me);
    return { tree: onTrack(up.tree, c, up.track), removed: [], changed: [], track: up.track, ...(up.added ? { added: up.added } : {}) };
  }
  return { tree, removed: [], changed: [], track };
}

/** Each clip's id unique in the composition: a copy or a new clip takes the next free one. */
export const freeClipId = (tree: TsxTree, want: string) => freeId(want, idsIn(tree));
