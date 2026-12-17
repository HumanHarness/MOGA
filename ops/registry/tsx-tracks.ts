// The timeline operations on a track composition written in TSX (`timeline="tracks"`, docs/decisions/timeline.md §5;
// tsx-format.md#tracks): moving, trimming, splitting and deleting the clips its `<Track>`s hold, with overwrite, insert
// and ripple; adding, moving, deleting and setting the tracks themselves; and separating a video's own sound onto a
// track. Same inputs and answers as on a JSON composition; each is one change of the file, printed back canonically, and
// keeps I4 to I7 (core/tsx-tracks.ts does the editing). Part of the operation registry (DP6).
import { toFrames } from '../../core/core.ts';
import { LABELS } from '../../core/labels.ts';
import type { TimedElement } from '../../core/timeline-edit-rpc.ts';
import { findElement, setAttr } from '../../core/tsx-attr.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { numberOf } from '../../core/tsx-time.ts';
import type { TsxTree } from '../../core/tsx-tree.ts';
import {
  addTrack,
  clipOf,
  cutClip,
  fpsOf,
  freeClipId,
  freeOver,
  inOrder,
  isTrackTree,
  lanes,
  laneOf,
  moveClip,
  moveTrack,
  onTrack,
  overlapIn,
  shiftAfter,
  switchOf,
  trackBelow,
  trackId,
  trackName,
  trimClip,
  unlocked,
  land,
  type Clip,
  type Lane,
} from '../../core/tsx-tracks.ts';
import type { Context } from '../context.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { ok } from './tsx-elements.ts';
import { tsxDeleteElements, tsxMoveElements, tsxSplitElement, tsxTrimElements, windows, type TsxTimelineInput } from './tsx-timeline.ts';

type Time = number | string;
const ID = /^[A-Za-z_][\w-]*$/;
const LAYERS = 'is for track compositions: a layer composition has a row per element';

/** A composition time or a signed shift ("12f", -0.5) in whole frames. */
const framesOf = (tree: TsxTree, t: Time) => Math.round(toFrames(t, fpsOf(tree)) + 1e-9);

/** The file's tree, refused unless it is a track composition. */
function trackTree(ctx: Context, rel: string, op: string): TsxTree {
  const tree = readTsx(ctx.project.dir, rel).tree;
  if (!isTrackTree(tree)) throw new Error(`${op} ${LAYERS}`);
  return tree;
}

/** The clips named, each once. */
function picked(tree: TsxTree, names: string[]): { clip: Clip; lane: Lane }[] {
  const out = new Map<string, { clip: Clip; lane: Lane }>();
  for (const n of names) {
    const p = clipOf(tree, n);
    out.set(p.clip.id, p);
  }
  return [...out.values()];
}

/** Each clip's window now, on the composition's clock (with where its source shows from). */
function timed(tree: TsxTree, ids: Iterable<string>): TimedElement[] {
  const root = tree.root[0]!.id;
  return windows(
    tree,
    [...new Set(ids)].map((id) => `${root}/${clipOf(tree, id).lane.id}/${id}`),
  );
}

/** The tree with its clips in order, refused when two of a track would overlap (I5), and written. */
function finish(ctx: Context, rel: string, tree: TsxTree, why: string): TsxTree {
  const sorted = inOrder(tree);
  const overlap = overlapIn(sorted);
  if (overlap) throw new Error(`${overlap}: ${why}`);
  writeTsxTree(ctx.project.dir, rel, sorted);
  return sorted;
}

/** What changed besides the elements asked for: the windows of those still there. */
function others(tree: TsxTree, changed: string[], but: Set<string>, removed: string[]) {
  const left = changed.filter((id) => !but.has(id) && !removed.includes(id));
  return left.length ? { moved: timed(tree, left) } : {};
}

export function trackMove(ctx: Context, rel: string, i: TsxTimelineInput & { elements: string[]; by: number; newTrack?: number }) {
  if (i.row !== undefined) throw new Error('row is for layer compositions: in a track composition give track');
  if (i.overwrite && i.insert) throw new Error('overwrite or insert, one of them');
  const how = i.overwrite ? 'overwrite' : i.insert ? 'insert' : null;
  let tree = readTsx(ctx.project.dir, rel).tree;
  const els = picked(tree, i.elements);
  if (how && els.length !== 1) throw new Error(`${how} moves one element at a time`);
  if (i.track !== undefined && i.newTrack !== undefined) throw new Error('track or newTrack, one of them');
  // onto a new track made for them, in the same change
  const made = i.newTrack === undefined ? null : trackId(tree, 'v');
  if (made !== null) tree = addTrack(tree, i.newTrack!, made);
  const to = made !== null ? laneOf(lanes(tree), made) : i.track === undefined ? null : laneOf(lanes(tree), i.track);
  if (to) unlocked(to);
  for (const { clip, lane } of els) {
    unlocked(lane, clip.id, 'the move');
    if (clip.from + i.by < 0) throw new Error(`\`${clip.id}\` would start before the composition`);
  }
  for (const { clip } of els) {
    tree = moveClip(tree, clip, i.by);
    if (to) tree = onTrack(tree, clip, to.id);
  }
  let removed: string[] = [];
  let changed: string[] = [];
  if (how) {
    const me = els[0]!.clip;
    const l = land(tree, me.id, to?.id ?? me.track, how);
    ({ tree, removed, changed } = l);
  }
  tree = finish(ctx, rel, tree, 'move them less, onto a free stretch, or overwrite or insert');
  const ids = new Set(els.map((e) => e.clip.id));
  return {
    elements: timed(tree, ids),
    ...(removed.length ? { removed } : {}),
    ...others(tree, changed, ids, removed),
    ...(made !== null ? { tracks: [made] } : {}),
  };
}

export function trackTrim(ctx: Context, rel: string, i: TsxTimelineInput & { elements: string[]; edge: 'head' | 'tail' }) {
  if ((i.by === undefined) === (i.to === undefined)) throw new Error('give by (how far) or to (where the edge goes), one of them');
  let tree = readTsx(ctx.project.dir, rel).tree;
  const els = picked(tree, i.elements);
  if (i.ripple && els.length > 1) throw new Error('a ripple trim moves one element at a time');
  const changed: string[] = [];
  for (const e of els) {
    const { clip: c, lane } = clipOf(tree, e.clip.id);
    unlocked(lane, c.id, 'the trim');
    const old = i.edge === 'head' ? c.from : c.to;
    const delta = (i.to !== undefined ? framesOf(tree, i.to) : old + framesOf(tree, i.by!)) - old;
    if (!delta) continue;
    if (!i.ripple) {
      tree = trimClip(tree, c, i.edge, delta);
      continue;
    }
    // a head ripple keeps where the clip starts: it shows from further in (or earlier) and ends earlier (or later); the
    // move and the trim go in the order that never puts its start before the composition's
    if (i.edge === 'head') tree = delta < 0 ? trimClip(moveClip(tree, c, -delta), c, 'head', delta) : moveClip(trimClip(tree, c, 'head', delta), c, -delta);
    else tree = trimClip(tree, c, 'tail', delta);
    const shifted = shiftAfter(tree, lane.id, old, i.edge === 'tail' ? delta : -delta, new Set([c.id]));
    tree = shifted.tree;
    changed.push(...shifted.changed);
  }
  tree = finish(ctx, rel, tree, i.ripple ? 'the ripple would run them into each other' : 'trim with ripple to move what comes after, or trim it less');
  const ids = new Set(els.map((e) => e.clip.id));
  return { elements: timed(tree, ids), ...others(tree, changed, ids, []) };
}

export function trackSplit(ctx: Context, rel: string, i: { element: string; at: Time }) {
  const tree = readTsx(ctx.project.dir, rel).tree;
  const { clip, lane } = clipOf(tree, i.element);
  unlocked(lane, clip.id, 'the split');
  const cut = cutClip(tree, clip, framesOf(tree, i.at));
  const next = finish(ctx, rel, cut.tree, 'cut it elsewhere');
  return { elements: timed(next, [clip.id, cut.part]), added: cut.part };
}

export function trackDelete(ctx: Context, rel: string, i: { elements: string[]; ripple?: boolean }) {
  let tree = readTsx(ctx.project.dir, rel).tree;
  const els = picked(tree, i.elements);
  for (const { clip, lane } of els) unlocked(lane, clip.id, 'the delete');
  const ids = new Set(els.map((e) => e.clip.id));
  const changed: string[] = [];
  // latest first, so each shift is worked out on where the later ones already are
  if (i.ripple)
    for (const g of [...els].sort((a, b) => b.clip.from - a.clip.from)) {
      const now = clipOf(tree, g.clip.id).clip;
      const shifted = shiftAfter(tree, g.lane.id, now.to, now.from - now.to, ids);
      tree = shifted.tree;
      changed.push(...shifted.changed);
    }
  const root = tree.root[0]!.id;
  tree = ok(editTree(tree, { edit: 'delete', elements: els.map((e) => `${root}/${e.clip.track}/${e.clip.id}`) }));
  tree = finish(ctx, rel, tree, 'the ripple would run them into each other');
  return { elements: [...ids], ...others(tree, changed, ids, []) };
}

/** The gaps of a track, in frames: from the composition's start or a clip's end to the next clip's start. */
function gapsOf(lane: Lane): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  let end = 0;
  for (const c of lane.clips) {
    if (c.from > end) out.push({ from: end, to: c.from });
    end = Math.max(end, c.to);
  }
  return out;
}

/** Closes one gap of a track (the one at `at`), or all of them: what comes after moves earlier by the gap's length, on
 * the track and every track that syncs, as a ripple delete of the gap would. */
export function tsxCloseGaps(ctx: Context, rel: string, i: { track: string; at?: Time }) {
  let tree = trackTree(ctx, rel, 'close_gaps');
  const lane = laneOf(lanes(tree), i.track);
  let gaps = gapsOf(lane);
  if (i.at !== undefined) {
    const at = framesOf(tree, i.at);
    const g = gaps.find((x) => x.from <= at && at < x.to);
    if (!g) throw new Error(`${trackName(lane)} has no gap at ${i.at}: a gap is a stretch between its start or a clip and the next clip`);
    gaps = [g];
  }
  const changed = new Set<string>();
  // latest first, so each shift is worked out on where the later clips already are
  for (const g of [...gaps].sort((a, b) => b.from - a.from)) {
    const shifted = shiftAfter(tree, lane.id, g.to, g.from - g.to, new Set());
    tree = shifted.tree;
    for (const id of shifted.changed) changed.add(id);
  }
  if (gaps.length) tree = finish(ctx, rel, tree, 'the ripple would run them into each other');
  return { moved: timed(tree, changed) };
}

/** A track's id from the name asked for: a TSX track is called by its id. */
function idFrom(name: string): string {
  const id = name.replace(/\s+/g, ' ').trim();
  if (!ID.test(id))
    throw new Error(`a TSX track is called by its id: \`${name}\` is not one (a letter first, then letters, digits, - or _); its number shows otherwise`);
  return id;
}

export function tsxAddTrack(ctx: Context, rel: string, i: { at?: number; name?: string }) {
  let tree = trackTree(ctx, rel, 'add_track');
  const id = i.name !== undefined && i.name.trim() ? idFrom(i.name) : trackId(tree, 'v');
  tree = addTrack(tree, i.at ?? lanes(tree).length, id);
  writeTsxTree(ctx.project.dir, rel, tree);
  return { track: id, tracks: lanes(tree).map((l) => l.id) };
}

export function tsxMoveTrack(ctx: Context, rel: string, i: { track: string; to: number }) {
  const tree = moveTrack(trackTree(ctx, rel, 'move_track'), i.track, i.to);
  writeTsxTree(ctx.project.dir, rel, tree);
  return { tracks: lanes(tree).map((l) => l.id) };
}

export function tsxDeleteTrack(ctx: Context, rel: string, i: { track: string }) {
  let tree = trackTree(ctx, rel, 'delete_track');
  const ls = lanes(tree);
  const lane = laneOf(ls, i.track);
  if (ls.length === 1) throw new Error('a track composition keeps at least one track: this is its last');
  unlocked(lane);
  tree = ok(editTree(tree, { edit: 'delete', elements: [`${tree.root[0]!.id}/${lane.id}`] }));
  writeTsxTree(ctx.project.dir, rel, tree);
  return { tracks: lanes(tree).map((l) => l.id), removed: lane.clips.map((c) => c.id) };
}

const SWITCHES = ['off', 'solo', 'muted', 'locked'] as const;

export function tsxSetTrack(
  ctx: Context,
  rel: string,
  i: { tracks: string[]; name?: string; off?: boolean; solo?: boolean; muted?: boolean; locked?: boolean; sync?: boolean; label?: string | null },
) {
  if (!SWITCHES.some((k) => i[k] !== undefined) && i.sync === undefined && i.name === undefined && i.label === undefined)
    throw new Error('give a switch (off, solo, muted, locked, sync), label or name to set');
  if (typeof i.label === 'string' && !(LABELS as readonly string[]).includes(i.label)) throw new Error(`label is one of ${LABELS.join(', ')}, or null`);
  let tree = trackTree(ctx, rel, 'set_track');
  const ids = [...new Set(i.tracks)];
  for (const id of ids) laneOf(lanes(tree), id);
  if (i.name !== undefined && ids.length !== 1) throw new Error('name is for one track at a time');
  const root = tree.root[0]!.id;
  const set = (id: string, attr: string, src: string | null) => {
    const f = findElement(tree, `${root}/${id}`);
    if ('why' in f) throw new Error(f.why);
    if (src === null ? f.el.attrs[attr] === undefined : f.el.attrs[attr] === src) return;
    tree = ok(setAttr(tree, `${root}/${id}`, attr, src));
  };
  for (const id of ids) {
    for (const k of SWITCHES) if (i[k] !== undefined) set(id, k, i[k] ? '{true}' : null);
    // sync is on unless written off
    if (i.sync !== undefined) set(id, 'sync', i.sync ? null : '{false}');
    if (i.label !== undefined) set(id, 'label', i.label === null ? null : JSON.stringify(i.label));
  }
  let out = ids;
  if (i.name !== undefined) {
    const to = idFrom(i.name);
    if (to !== ids[0]) {
      tree = ok(editTree(tree, { edit: 'rename', element: `${root}/${ids[0]}`, to }));
      out = [to];
    }
  }
  writeTsxTree(ctx.project.dir, rel, tree);
  return { tracks: out };
}

/** What a sound separated from a video keeps of it: where it plays from, and when. */
const SOUND = ['src', 'offset', 'start', 'duration', 'volume', 'fadeIn', 'fadeOut'];

export function tsxSeparateAudio(ctx: Context, rel: string, i: { elements: string[]; track?: string }) {
  let tree = readTsx(ctx.project.dir, rel).tree;
  const tracks = isTrackTree(tree);
  if (i.track !== undefined && !tracks) throw new Error('track is for track compositions: in a layer composition the sound goes on a row right below');
  const root = tree.root[0]!.id;
  const done: string[] = [];
  const added: string[] = [];
  const newTracks: string[] = [];
  for (const name of i.elements) {
    const f = findElement(tree, name);
    if ('why' in f) throw new Error(f.why);
    const el = f.el;
    if (done.includes(el.id)) continue;
    if (el.tag !== 'Video') throw new Error(`\`${el.id}\` is not a video: only a video's own sound separates (a composition's sound is its own elements)`);
    const speed = numberOf(el, 'speed');
    if (el.attrs.time !== undefined || (speed !== undefined && speed !== 1))
      throw new Error(`\`${el.id}\` plays its source at a speed or time of its own: a sound element plays at speed 1, so set its speed to 1 first`);
    if (switchOf(el, 'muted')) throw new Error(`\`${el.id}\` is already muted: there is no sound to separate`);
    if (switchOf(el, 'locked')) throw new Error(`\`${el.id}\` is locked: unlock it first (set_layers locked false)`);
    const id = freeClipId(tree, `${el.id}-audio`);
    const attrs = Object.fromEntries(SOUND.flatMap((k) => (el.attrs[k] !== undefined ? [[k, el.attrs[k]!]] : [])));
    let parent: string;
    let at: number | undefined;
    if (tracks) {
      const { clip, lane } = clipOf(tree, f.path.slice(1).join('/'));
      unlocked(lane, clip.id, 'separating its sound');
      if (i.track !== undefined) {
        const l = laneOf(lanes(tree), i.track);
        unlocked(l);
        if (!freeOver(l, clip.from, clip.to)) throw new Error(`${trackName(l)} is not free over \`${el.id}\`'s time: give another track, or leave track out`);
        parent = `${root}/${l.id}`;
      } else {
        const below = trackBelow(tree, lane.id, clip.from, clip.to);
        tree = below.tree;
        if (below.added) newTracks.push(below.added);
        parent = `${root}/${below.track}`;
      }
    } else {
      if (f.path.length !== 2) throw new Error(`\`${el.id}\` is inside a group: separate it where it is shown, or ungroup it first`);
      // a row right below it: what is written earlier draws under it
      parent = root;
      at = tree.root[0]!.children.findIndex((c) => c.id === el.id);
    }
    tree = ok(editTree(tree, { edit: 'add', parent, element: { tag: 'Audio', id, attrs }, ...(at !== undefined ? { at } : {}) }));
    tree = ok(setAttr(tree, f.path.join('/'), 'muted', '{true}'));
    done.push(el.id);
    added.push(id);
  }
  if (tracks) tree = finish(ctx, rel, tree, 'give another track');
  else writeTsxTree(ctx.project.dir, rel, tree);
  return { elements: done, added, ...(newTracks.length ? { tracks: newTracks } : {}) };
}

/** move_elements, trim_elements, split_element and delete_elements on a TSX composition: a track composition's here,
 * a layer composition's as ops/registry/tsx-timeline.ts does them. */
const onTracks = (ctx: Context, rel: string) => isTrackTree(readTsx(ctx.project.dir, rel).tree);
export const tsxMove = (ctx: Context, rel: string, i: TsxTimelineInput & { elements: string[]; by: number }) =>
  onTracks(ctx, rel) ? trackMove(ctx, rel, i) : tsxMoveElements(ctx, rel, i);
export const tsxTrim = (ctx: Context, rel: string, i: TsxTimelineInput & { elements: string[]; edge: 'head' | 'tail' }) =>
  onTracks(ctx, rel) ? trackTrim(ctx, rel, i) : tsxTrimElements(ctx, rel, i);
export const tsxSplit = (ctx: Context, rel: string, i: { element: string; at: Time }) =>
  onTracks(ctx, rel) ? trackSplit(ctx, rel, i) : tsxSplitElement(ctx, rel, i);
export const tsxDelete = (ctx: Context, rel: string, i: { elements: string[]; ripple?: boolean }) =>
  onTracks(ctx, rel) ? trackDelete(ctx, rel, i) : tsxDeleteElements(ctx, rel, i);
