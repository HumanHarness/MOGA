// Pure clip edits shared by the stage and timeline operations. Only the operation writes the tree.
import { toFrames } from './core.ts';
import { findElement } from './tsx-attr.ts';
import { editTree } from './tsx-edits.ts';
import { numberOf, playedIn } from './tsx-time.ts';
import { coded, refused, type Refusal } from './error-code.ts';
import type { TsxTree } from './tsx-tree.ts';
import {
  addTrack,
  clipOf,
  fpsOf,
  inOrder,
  land,
  laneOf,
  lanes,
  moveClip,
  moves,
  onTrack,
  overlapIn,
  shiftAfter,
  trackId,
  trimClip,
  unlocked,
  elementUnlocked,
  type Clip,
  type Lane,
} from './tsx-tracks.ts';

type Time = string | number;
type TrackInput = { row?: string; track?: string; new_track?: number; insert?: boolean; overwrite?: boolean; to?: Time; by?: Time; ripple?: boolean };
export const framesOf = (tree: TsxTree, t: Time) => Math.round(toFrames(t, fpsOf(tree)) + 1e-9);

export function picked(tree: TsxTree, names: string[]): { clip: Clip; lane: Lane }[] {
  const out = new Map<string, { clip: Clip; lane: Lane }>();
  for (const n of names) {
    const p = clipOf(tree, n);
    out.set(p.clip.id, p);
  }
  return [...out.values()];
}

export function checkedOrder(tree: TsxTree, why: string) {
  const sorted = inOrder(tree);
  const overlap = overlapIn(sorted);
  if (overlap) throw coded('timeline/overlap', {}, `${overlap}: ${why}`);
  return sorted;
}

/** Where frame `at` of track `l`, as it was, is once `gone` has left its stretch and the tracks that sync closed it (as
 * shiftAfter does): what starts at or after its end comes its length earlier, and what started before it stays, so a
 * place inside or at the end of a clip that stays keeps its frame, a place in the closed stretch is where it began, and
 * past its end on a track where nothing moves keeps its frame. */
function closedAt(l: Lane, gone: Clip, at: number): number {
  if (at <= gone.from) return at;
  // past its end on a track where nothing comes after it, nothing moves
  if (at >= gone.to && !l.clips.some((c) => c.id !== gone.id && c.from >= gone.to)) return at;
  const kept = l.clips.filter((c) => c.id !== gone.id && c.from < gone.to && c.from < at).reduce((m, c) => Math.max(m, Math.min(c.to, at)), -Infinity);
  return Math.max(at >= gone.to ? at - (gone.to - gone.from) : gone.from, kept);
}

export function planTrackMove(tree: TsxTree, i: TrackInput & { elements: string[]; by: number }) {
  if (i.row !== undefined) throw new Error('row is for layer compositions: in a track composition give track');
  if (i.overwrite && i.insert) throw new Error('overwrite or insert, one of them');
  const how = i.overwrite ? 'overwrite' : i.insert ? 'insert' : null;
  const els = picked(tree, i.elements);
  if (how && els.length !== 1) throw new Error(`${how} moves one element at a time`);
  if (i.track !== undefined && i.new_track !== undefined) throw new Error('track or new_track, one of them');
  for (const { clip, lane } of els) {
    unlocked(lane, clip, 'the move');
    if (clip.from + i.by < 0) throw coded('timeline/before_zero', { id: clip.id }, `\`${clip.id}\` would start before the composition`);
  }
  // a new empty track at that place (counted from the bottom, as add_track's at) takes them, in the same change
  let added: string | undefined;
  if (i.new_track !== undefined) {
    added = trackId(tree, 'v');
    tree = addTrack(tree, i.new_track, added);
  }
  const to = added !== undefined ? laneOf(lanes(tree), added) : i.track === undefined ? null : laneOf(lanes(tree), i.track);
  if (to) unlocked(to);
  let removed: string[] = [];
  let changed: string[] = [];
  // ripple: the clip closes the gap it leaves on its track (and on the tracks that sync), as a ripple delete would,
  // worked out where everything is before it moves. On its own track with insert it is taken out and spliced back in
  // (Avid's extract/splice-in). Either way `by` says where it lands among what was there before the gap closed, so on a
  // track that closes the gap too (its own, or one that syncs) the place moves with what is there (closedAt); a track
  // that does not sync stays where it was. On its own track without insert there is no gap to close
  let by = i.by;
  if (i.ripple) {
    if (els.length !== 1) throw new Error('a ripple move moves one element at a time');
    const { clip, lane } = els[0]!;
    const leaves = !!to && to.id !== lane.id;
    if (leaves || i.insert) {
      const len = clip.to - clip.from;
      const shifted = shiftAfter(tree, lane.id, clip.to, -len, new Set([clip.id]));
      tree = shifted.tree;
      changed = shifted.changed;
      const target = leaves ? to! : lane;
      if (moves(target, lane.id)) by = closedAt(target, clip, clip.from + i.by) - clip.from;
    }
  }
  for (const { clip } of els) {
    tree = moveClip(tree, clip, by);
    if (to) tree = onTrack(tree, clip, to.id);
  }
  if (how) {
    const me = els[0]!.clip;
    const l = land(tree, me.id, to?.id ?? me.track, how);
    tree = l.tree;
    removed = l.removed;
    changed = [...changed, ...l.changed];
  }
  tree = checkedOrder(tree, 'move them less, onto a free stretch, or overwrite or insert');
  const ids = new Set(els.map((e) => e.clip.id));
  return { tree, ids, changed, removed, ...(added !== undefined ? { added } : {}) };
}

export function planTrackTrim(tree: TsxTree, i: TrackInput & { elements: string[]; edge: 'head' | 'tail' }) {
  if ((i.by === undefined) === (i.to === undefined)) throw new Error('give by (how far) or to (where the edge goes), one of them');
  const els = picked(tree, i.elements);
  if (i.ripple && els.length > 1) throw new Error('a ripple trim moves one element at a time');
  const changed: string[] = [];
  for (const e of els) {
    const { clip: c, lane } = clipOf(tree, e.clip.id);
    unlocked(lane, c, 'the trim');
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
  tree = checkedOrder(tree, i.ripple ? 'the ripple would run them into each other' : 'trim with ripple to move what comes after, or trim it less');
  const ids = new Set(els.map((e) => e.clip.id));
  return { tree, ids, changed, removed: [] as string[] };
}

export function planSlip(tree: TsxTree, i: { elements: string[]; by: number }) {
  const by = i.by / fpsOf(tree);
  const out: { element: string; in: number }[] = [];
  for (const name of i.elements) {
    const f = findElement(tree, name);
    if ('why' in f) throw refused(f);
    elementUnlocked(f.el);
    if (f.el.tag !== 'Video' && f.el.tag !== 'Audio')
      throw coded('timeline/wrong_kind', { id: f.el.id }, `"${name}" plays no source: only a <Video> or an <Audio> slips`);
    if (f.el.attrs.offset !== undefined && numberOf(f.el, 'offset') === null)
      throw coded('timeline/time_written', { id: f.el.id }, `"${name}"'s offset is not a number: change it in the file`);
    if (f.el.attrs.time !== undefined)
      throw coded('timeline/time_written', { id: f.el.id }, `"${name}"'s time is remapped (time): change its keyframes instead`);
    // what it plays in that time, at its speed; a still frame plays nothing, so it moves by the time itself
    const still = numberOf(f.el, 'speed') === 0;
    const moved = still ? { offset: `{${(numberOf(f.el, 'offset') ?? 0) + by}}` } : playedIn(f.el, f.el.attrs, by, fpsOf(tree));
    if ('why' in moved) throw refused(moved as Refusal);
    const next = Math.round((numberOf({ ...f.el, attrs: moved }, 'offset') ?? 0) * 10000) / 10000;
    if (next < 0) throw coded('timeline/source_bounds', { id: f.el.id }, `"${name}" would show from before its source starts`);
    const edit = editTree(tree, { edit: 'attr', element: f.path.join('/'), attr: 'offset', value: '{' + next + '}' });
    if (!edit.ok) throw refused(edit);
    tree = edit.tree;
    out.push({ element: f.el.id, in: next });
  }
  return { tree, elements: out };
}
