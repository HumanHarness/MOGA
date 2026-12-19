// Pure clip edits shared by the stage and timeline operations. Only the operation writes the tree.
import { toFrames } from './core.ts';
import { findElement } from './tsx-attr.ts';
import { editTree } from './tsx-edits.ts';
import { valueOf } from './tsx-values.ts';
import { refused } from './error-code.ts';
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
  onTrack,
  overlapIn,
  shiftAfter,
  trackId,
  trimClip,
  unlocked,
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
  if (overlap) throw new Error(`${overlap}: ${why}`);
  return sorted;
}

export function planTrackMove(tree: TsxTree, i: TrackInput & { elements: string[]; by: number }) {
  if (i.row !== undefined) throw new Error('row is for layer compositions: in a track composition give track');
  if (i.overwrite && i.insert) throw new Error('overwrite or insert, one of them');
  const how = i.overwrite ? 'overwrite' : i.insert ? 'insert' : null;
  const els = picked(tree, i.elements);
  if (how && els.length !== 1) throw new Error(`${how} moves one element at a time`);
  if (i.track !== undefined && i.new_track !== undefined) throw new Error('track or new_track, one of them');
  for (const { clip, lane } of els) {
    unlocked(lane, clip.id, 'the move');
    if (clip.from + i.by < 0) throw new Error(`\`${clip.id}\` would start before the composition`);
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
  // worked out where everything is before it moves. Onto another track it lands `by` along as before; on its own track
  // with insert it is taken out and spliced back in (Avid's extract/splice-in): `by` says where it lands on the track
  // as it was, so past its own end it lands its length earlier, and inside its own stretch it stays. On its own track
  // without insert there is no gap to close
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
      const at = clip.from + i.by;
      if (!leaves) by = at >= clip.to ? i.by - len : at > clip.from ? 0 : i.by;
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
    if (f.el.tag !== 'Video' && f.el.tag !== 'Audio') throw new Error(`"${name}" plays no source: only a <Video> or an <Audio> slips`);
    const v = f.el.attrs.offset === undefined ? null : valueOf(f.el.attrs.offset);
    const now = v === null ? 0 : v.kind === 'number' ? v.n : null;
    if (now === null) throw new Error(`"${name}"'s offset is not a number: change it in the file`);
    const next = Math.round((now + by) * 10000) / 10000;
    if (next < 0) throw new Error(`"${name}" would show from before its source starts`);
    const edit = editTree(tree, { edit: 'attr', element: f.path.join('/'), attr: 'offset', value: '{' + next + '}' });
    if (!edit.ok) throw refused(edit);
    tree = edit.tree;
    out.push({ element: f.el.id, in: next });
  }
  return { tree, elements: out };
}
