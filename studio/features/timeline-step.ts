// Reaching one clip from the keyboard (#2439, docs/decisions/timeline.md §7.6): step the pick to the clip before or after
// the picked one on its row, or to the nearest clip on the row above or below. With nothing picked it starts from the
// playhead on the bottom row (track 1 of a track composition). The playhead goes to the newly picked clip's start, so the
// preview shows it, and the clip picked is said (timeline-say.ts).
import { untracked } from 'nsh';
import type { RowClip, TimelineRow } from '../../core/timeline-edit-rpc.ts';
import { playhead, selection } from '../store';
import { pickLayer, picksOf, seek } from './feedback';
import { pickedClip, rows } from './timeline-rows';
import { sayPicked } from './timeline-say';
import { pickedTrack } from './timeline-track-pick';

type Spot = { row: number; clip: RowClip };

/** Whether `c` on row `r` is picked: a track's clip by its id or its track's path, a layer's row by its element. */
const isPicked = (ids: readonly string[], r: TimelineRow, c: RowClip) => ids.some((id) => pickedClip(id, r.id, c.element) || (!!r.layer && id === r.id));

/** The rows with what can be picked on them, top first, each row's clips in time order. A locked row is left out. */
function reachable(): { row: TimelineRow; clips: RowClip[] }[] {
  return (untracked(rows)?.rows ?? []).map((row) => ({ row, clips: row.locked ? [] : [...row.clips].sort((a, b) => a.start - b.start) }));
}

/** The first picked clip, as a row index (top first) and the clip. */
function pickedSpot(list = reachable()): Spot | null {
  const s = untracked(selection);
  const ids = [s?.layer, ...picksOf(s).map((p) => p.layer)].filter((id): id is string => !!id);
  if (!ids.length) return null;
  for (let row = 0; row < list.length; row++) {
    const clip = list[row]!.clips.find((c) => isPicked(ids, list[row]!.row, c));
    if (clip) return { row, clip };
  }
  return null;
}

/** How far `t` is from a clip's stretch: 0 inside it. */
const away = (c: RowClip, t: number) => (t < c.start ? c.start - t : t >= c.end ? t - c.end + 1e-9 : 0);

function pick(at: Spot) {
  pickLayer('', at.clip.element);
  pickedTrack.set(null);
  seek(at.clip.start);
  sayPicked();
}

/** Picks the clip after (1) or before (-1) the picked one on its row. Nothing picked: on the bottom row with a clip, the
 * one under the playhead or the next after it (1), or the one before it (-1). False when there is none that way. */
export function stepClip(dir: 1 | -1): boolean {
  const list = reachable();
  const from = pickedSpot(list);
  if (from) {
    const on = list[from.row]!.clips;
    const next = on[on.indexOf(from.clip) + dir];
    if (!next) return false;
    pick({ row: from.row, clip: next });
    return true;
  }
  const t = untracked(playhead);
  for (let row = list.length - 1; row >= 0; row--) {
    const on = list[row]!.clips;
    const clip = dir > 0 ? on.find((c) => c.end > t + 1e-6) : on.findLast((c) => c.start < t - 1e-6);
    if (clip) {
      pick({ row, clip });
      return true;
    }
  }
  return false;
}

/** Picks the clip on the next row up (1) or down (-1) that has one, nearest the picked clip's start (the playhead when
 * nothing is picked, from the bottom row going up, the top going down). False when no row that way has a clip. */
export function stepRow(dir: 1 | -1): boolean {
  const list = reachable();
  const from = pickedSpot(list);
  const t = from ? from.clip.start : untracked(playhead);
  // rows are top first: up is a smaller index
  let row = from ? from.row - dir : dir > 0 ? list.length - 1 : 0;
  for (; row >= 0 && row < list.length; row -= dir) {
    const on = list[row]!.clips;
    if (!on.length) continue;
    const clip = on.reduce((best, c) => (away(c, t) < away(best, t) ? c : best));
    pick({ row, clip });
    return true;
  }
  return false;
}
