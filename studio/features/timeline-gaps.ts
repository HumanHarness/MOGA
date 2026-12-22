// Gaps on a track composition's tracks (docs/decisions/timeline.md §7.1, issue 1864): a press on a track's empty
// stretch between its start or a clip and the next clip picks that gap, drawn on the lane; Delete then closes it
// (close_gaps at its middle), so what comes after moves earlier on the track and every track that syncs. A track's menu
// closes every gap it has. The magnetic main track (N, off at first, kept on this device) makes track 1 edit without
// leaving gaps: what lands on it inserts, and a delete or trim there ripples.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { RowClip, TimelineRows } from '../../core/timeline-edit-rpc.ts';
import { rpc } from '../api';
import { here, scoped } from '../scope';
import { refresh, selection, tell, timelineComposition } from '../store';
import { magnetic } from './params';
import { rows } from './timeline-rows';
import { errorWords } from './error-words';

/** A picked gap: the track it is on and its stretch, in seconds (null: none). */
export const pickedGap = scoped<{ track: string; from: number; to: number } | null>(null);

/** The gap of a track's clips that holds time `t`: from the composition's start or a clip's end to the next clip. After
 * the last clip there is no gap, only the rest of the composition. */
export function gapAt(clips: readonly Pick<RowClip, 'start' | 'end'>[], t: number): { from: number; to: number } | null {
  let end = 0;
  for (const c of [...clips].sort((a, b) => a.start - b.start)) {
    if (t < c.start) return c.start > end && t >= end ? { from: end, to: c.start } : null;
    end = Math.max(end, c.end);
  }
  return null;
}

/** Picks the gap of a track under time `t` (and lets the elements' pick go); false when no gap is there. */
export function pickGap(track: string, t: number): boolean {
  const r = untracked(rows);
  const row = r?.layout === 'tracks' ? r.rows.find((x) => x.id === track && !x.layer) : null;
  const g = row && !row.locked ? gapAt(row.clips, t) : null;
  pickedGap.set(g && { track, ...g });
  return !!g;
}

/** Closes one gap of a track (the one holding `at`), or every gap it has: one change, one undo. */
export async function closeGaps(track: string, at?: number, w = here()) {
  const name = untracked(timelineComposition);
  const v = untracked(rows)?.version;
  if (!name) return;
  try {
    await rpc('close_gaps', { composition: name, track, ...(at !== undefined ? { at } : {}), ...(v ? { base: v } : {}) }, w);
  } catch (e) {
    return w.run(() => tell(errorWords(e)));
  }
  w.run(() => pickedGap.set(null));
  await w.run(refresh);
}

/** The Delete key on a picked gap: closes it. False when no gap is picked, so Delete goes on to what else is picked. */
export function closePickedGap(w = here()): boolean {
  const g = untracked(pickedGap);
  if (!g || untracked(selection)) return false;
  void closeGaps(g.track, (g.from + g.to) / 2, w);
  return true;
}

/** Track 1, the main track that magnetic editing acts on: the bottom track (rows list the top first). */
export function mainTrack(r: TimelineRows | null | undefined): string | null {
  if (r?.layout !== 'tracks') return null;
  return r.rows.filter((x) => !x.layer).at(-1)?.id ?? null;
}

/** Whether a gesture on `track` edits magnetically: the switch is on and it is the main track. */
export function magneticOn(track: string | null | undefined): boolean {
  return !!track && untracked(magnetic) && track === mainTrack(untracked(rows));
}

/** The track an element is on, in a track composition. */
export function trackOfElement(element: string): string | null {
  const r = untracked(rows);
  if (r?.layout !== 'tracks') return null;
  return r.rows.find((x) => !x.layer && x.clips.some((c) => c.element === element))?.id ?? null;
}

/** Says the switch's new state, for a person who turned it by key. */
export function toggleMagnetic(set: (on: boolean) => void) {
  const on = !untracked(magnetic);
  set(on);
  tell(on ? tr('timeline.magnetic_said_on') : tr('timeline.magnetic_said_off'));
}
