// The timeline operations on a track composition written in TSX (`timeline="tracks"`, docs/decisions/timeline.md §5;
// tsx-format.md#tracks): moving, trimming, splitting and deleting the clips its `<Track>`s hold, with overwrite, insert
// and ripple; adding, moving, deleting and setting the tracks themselves; and separating a video's own sound onto a
// track. Same inputs and answers as on a JSON composition; each is one change of the file, printed back canonically, and
// keeps I4 to I7 (core/tsx-tracks.ts does the editing). Part of the operation registry (DP6).
import { insideSource } from '../../core/tsx-source.ts';
import { compositionLength } from '../tsx-length.ts';
import { framesOf, picked, checkedOrder, planTrackMove, planTrackTrim } from '../../core/tsx-clip-edit.ts';
import { LABELS } from '../../core/labels.ts';
import type { TimedElement } from '../../core/timeline-edit-rpc.ts';
import { findElement, setAttr } from '../../core/tsx-attr.ts';
import { editTree } from '../../core/tsx-edits.ts';
import { numberOf } from '../../core/tsx-time.ts';
import { textSource } from '../../core/tsx-values.ts';
import type { TsxTree } from '../../core/tsx-tree.ts';
import {
  addTrack,
  clipOf,
  cutClip,
  freeClipId,
  freeOver,
  isTrackTree,
  lanes,
  laneOf,
  moveTrack,
  type Lane,
  pushFrom,
  shiftAfter,
  switchOf,
  trackBelow,
  trackId,
  trackName,
  unlocked,
  elementUnlocked,
} from '../../core/tsx-tracks.ts';
import type { Context } from '../context.ts';
import { coded, refused } from '../../core/error-code.ts';
import { readTsx, writeTsxTree } from '../tsx-nodes.ts';
import { checkMoveBase, type MoveInput } from './tsx-move-base.ts';
import { ok } from './tsx-elements.ts';
import { checkLayerBase, tsxDeleteElements, tsxMoveElements, tsxSplitElement, tsxTrimElements, windows, type TsxTimelineInput } from './tsx-timeline.ts';

type Time = number | string;
const LAYERS = 'is for track compositions: a layer composition has a row per element';

/** The file's tree, refused unless it is a track composition. */
function trackTree(ctx: Context, rel: string, op: string): TsxTree {
  const tree = readTsx(ctx.project.dir, rel).tree;
  if (!isTrackTree(tree)) throw new Error(`${op} ${LAYERS}`);
  return tree;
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
  const sorted = checkedOrder(tree, why);
  writeTsxTree(ctx.project.dir, rel, sorted);
  return sorted;
}

/** What changed besides the elements asked for: the windows of those still there. */
function others(tree: TsxTree, changed: string[], but: Set<string>, removed: string[]) {
  const left = changed.filter((id) => !but.has(id) && !removed.includes(id));
  return left.length ? { moved: timed(tree, left) } : {};
}

function trackMove(ctx: Context, rel: string, source: TsxTree, i: MoveInput) {
  const plan = planTrackMove(source, i);
  writeTsxTree(ctx.project.dir, rel, plan.tree);
  const { tree, ids, changed, removed, added } = plan;
  return {
    elements: timed(tree, ids),
    ...(added !== undefined ? { tracks: [added] } : {}),
    ...(removed.length ? { removed } : {}),
    ...others(tree, changed, ids, removed),
  };
}

export function trackTrim(ctx: Context, rel: string, i: TsxTimelineInput & { elements: string[]; edge: 'head' | 'tail' }) {
  const before = readTsx(ctx.project.dir, rel).tree;
  const plan = planTrackTrim(before, i);
  const paths = [...plan.ids].flatMap((id) => {
    const { clip } = clipOf(before, id);
    return [[before.root[0]!.id, clip.track, clip.id]];
  });
  insideSource(before, plan.tree, rel, paths, i.edge, compositionLength(ctx.project.dir));
  writeTsxTree(ctx.project.dir, rel, plan.tree);
  const { tree, ids, changed, removed } = plan;
  return { elements: timed(tree, ids), ...(removed.length ? { removed } : {}), ...others(tree, changed, ids, removed) };
}

export function trackSplit(ctx: Context, rel: string, i: { element: string; at: Time }) {
  const tree = readTsx(ctx.project.dir, rel).tree;
  const { clip, lane } = clipOf(tree, i.element);
  unlocked(lane, clip, 'the split');
  const cut = cutClip(tree, clip, framesOf(tree, i.at));
  const next = finish(ctx, rel, cut.tree, 'cut it elsewhere');
  return { elements: timed(next, [clip.id, cut.part]), added: cut.part };
}

export function trackDelete(ctx: Context, rel: string, i: { elements: string[]; ripple?: boolean }) {
  let tree = readTsx(ctx.project.dir, rel).tree;
  const els = picked(tree, i.elements);
  for (const { clip, lane } of els) unlocked(lane, clip, 'the delete');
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
    if (!g) throw coded('timeline/no_gap', {}, `${trackName(lane)} has no gap at ${i.at}: a gap is a stretch between its start or a clip and the next clip`);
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

/** Opens a gap at `at` (#1890): on the track (the bottom one when none is named) and every track that syncs, what is at
 * or after it moves `length` later, a clip it falls inside cut there and its second part moved, in one change. */
export function tsxInsertGap(ctx: Context, rel: string, i: { at: Time; length: Time; track?: string }) {
  let tree = trackTree(ctx, rel, 'insert_gap');
  const ls = lanes(tree);
  const lane = i.track === undefined ? ls[0] : laneOf(ls, i.track);
  if (!lane) throw coded('timeline/track_missing', { track: '' }, 'the composition has no track to open a gap on');
  const at = framesOf(tree, i.at);
  const by = framesOf(tree, i.length);
  if (at < 0) throw coded('timeline/before_zero', { id: lane.id }, `at is a time in the composition, not before its start (${i.at})`);
  if (by <= 0) throw coded('timeline/too_short', { id: lane.id }, `length is at least one frame (${i.length})`);
  const pushed = pushFrom(tree, lane.id, at, by, new Set());
  tree = finish(ctx, rel, pushed.tree, 'the gap would run them into each other');
  return { moved: timed(tree, pushed.changed) };
}

/** A track's name as written (`displayName`, any text, its spaces run together), or null for none: the track keeps its id. */
const nameSource = (name: string) => {
  const shown = name.replace(/\s+/g, ' ').trim();
  return shown ? textSource(shown) : null;
};

export function tsxAddTrack(ctx: Context, rel: string, i: { at?: number; name?: string }) {
  let tree = trackTree(ctx, rel, 'add_track');
  const id = trackId(tree, 'v');
  tree = addTrack(tree, i.at ?? lanes(tree).length, id);
  const named = i.name === undefined ? null : nameSource(i.name);
  if (named) tree = ok(setAttr(tree, `${tree.root[0]!.id}/${id}`, 'displayName', named));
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
  if (ls.length === 1) throw coded('timeline/track_last', {}, 'a track composition keeps at least one track: this is its last');
  unlocked(lane);
  for (const c of lane.clips) unlocked(lane, c, 'deleting the track');
  tree = ok(editTree(tree, { edit: 'delete', elements: [`${tree.root[0]!.id}/${lane.id}`] }));
  writeTsxTree(ctx.project.dir, rel, tree);
  return { tracks: lanes(tree).map((l) => l.id), removed: lane.clips.map((c) => c.id) };
}

const SWITCHES = ['off', 'solo', 'muted', 'locked'] as const;

export function tsxSetTrack(
  ctx: Context,
  rel: string,
  i: {
    tracks: string[];
    name?: string;
    off?: boolean;
    solo?: boolean;
    muted?: boolean;
    locked?: boolean;
    sync?: boolean;
    label?: string | null;
    volume?: number;
  },
) {
  if (!SWITCHES.some((k) => i[k] !== undefined) && i.sync === undefined && i.name === undefined && i.label === undefined && i.volume === undefined)
    throw new Error('give a switch (off, solo, muted, locked, sync), label, volume or name to set');
  if (i.volume !== undefined && !(Number.isFinite(i.volume) && i.volume >= 0 && i.volume <= 2))
    throw new Error(`volume is 0 to 2 (1: as its clips have it), not ${i.volume}`);
  if (typeof i.label === 'string' && !(LABELS as readonly string[]).includes(i.label)) throw new Error(`label is one of ${LABELS.join(', ')}, or null`);
  let tree = trackTree(ctx, rel, 'set_track');
  const ids = [...new Set(i.tracks)];
  for (const id of ids) laneOf(lanes(tree), id);
  if (i.name !== undefined && ids.length !== 1) throw new Error('name is for one track at a time');
  const root = tree.root[0]!.id;
  const set = (id: string, attr: string, src: string | null) => {
    const f = findElement(tree, `${root}/${id}`);
    if ('why' in f) throw refused(f);
    if (src === null ? f.el.attrs[attr] === undefined : f.el.attrs[attr] === src) return;
    tree = ok(setAttr(tree, `${root}/${id}`, attr, src));
  };
  for (const id of ids) {
    for (const k of SWITCHES) if (i[k] !== undefined) set(id, k, i[k] ? '{true}' : null);
    // sync is on unless written off
    if (i.sync !== undefined) set(id, 'sync', i.sync ? null : '{false}');
    if (i.label !== undefined) set(id, 'label', i.label === null ? null : JSON.stringify(i.label));
    // its fader: 1 is as its clips have it, so it is taken out
    if (i.volume !== undefined) set(id, 'volume', i.volume === 1 ? null : `{${+i.volume.toFixed(3)}}`);
    // its name, any text, beside its id, which stays (an empty one takes it away)
    if (i.name !== undefined) set(id, 'displayName', nameSource(i.name));
  }
  writeTsxTree(ctx.project.dir, rel, tree);
  return { tracks: ids };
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
    if ('why' in f) throw refused(f);
    const el = f.el;
    if (done.includes(el.id)) continue;
    if (el.tag !== 'Video')
      throw coded(
        'timeline/wrong_kind',
        { id: el.id },
        `\`${el.id}\` is not a video: only a video's own sound separates (a composition's sound is its own elements)`,
      );
    const speed = numberOf(el, 'speed');
    if (el.attrs.time !== undefined || (speed !== undefined && speed !== 1))
      throw coded(
        'timeline/time_written',
        { id: el.id },
        `\`${el.id}\` plays its source at a speed or time of its own: a sound element plays at speed 1, so set its speed to 1 first`,
      );
    if (switchOf(el, 'muted')) throw coded('timeline/already_muted', { id: el.id }, `\`${el.id}\` is already muted: there is no sound to separate`);
    elementUnlocked(el);
    const id = freeClipId(tree, `${el.id}-audio`);
    const attrs = Object.fromEntries(SOUND.flatMap((k) => (el.attrs[k] !== undefined ? [[k, el.attrs[k]!]] : [])));
    let parent: string;
    let at: number | undefined;
    if (tracks) {
      const { clip, lane } = clipOf(tree, f.path.slice(1).join('/'));
      unlocked(lane, clip, 'separating its sound');
      if (i.track !== undefined) {
        const l = laneOf(lanes(tree), i.track);
        unlocked(l);
        if (!freeOver(l, clip.from, clip.to))
          throw coded('timeline/overlap', {}, `${trackName(l)} is not free over \`${el.id}\`'s time: give another track, or leave track out`);
        parent = `${root}/${l.id}`;
      } else {
        const below = trackBelow(tree, lane.id, clip.from, clip.to);
        tree = below.tree;
        if (below.added) newTracks.push(below.added);
        parent = `${root}/${below.track}`;
      }
    } else {
      if (f.path.length !== 2) throw coded('timeline/group_mismatch', {}, `\`${el.id}\` is inside a group: separate it where it is shown, or ungroup it first`);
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
export function tsxMove(ctx: Context, rel: string, i: MoveInput) {
  const source = readTsx(ctx.project.dir, rel);
  checkMoveBase(ctx.project, rel, source, i);
  return isTrackTree(source.tree) ? trackMove(ctx, rel, source.tree, i) : tsxMoveElements(ctx, rel, i);
}
export function tsxTrim(ctx: Context, rel: string, i: TsxTimelineInput & { elements: string[]; edge: 'head' | 'tail' }) {
  checkLayerBase(ctx, rel, i.base, i.own);
  return onTracks(ctx, rel) ? trackTrim(ctx, rel, i) : tsxTrimElements(ctx, rel, i);
}
export const tsxSplit = (ctx: Context, rel: string, i: { element: string; at: Time; base?: string }) =>
  onTracks(ctx, rel) ? trackSplit(ctx, rel, i) : tsxSplitElement(ctx, rel, i);
export function tsxDelete(ctx: Context, rel: string, i: { elements: string[]; ripple?: boolean; cut?: boolean; base?: string }) {
  if (!onTracks(ctx, rel)) return tsxDeleteElements(ctx, rel, i);
  if (i.cut) throw new Error('cut is for layer compositions');
  return trackDelete(ctx, rel, i);
}
