// A new track made by a drop (docs/decisions/timeline.md §7.3): in a track composition, a clip dragged, or a library
// item carried, to the seam between two tracks or above the top one goes onto a new track made there, in the same
// change (move_elements / add_elements newTrack). A line on the seam shows where while it is held. Here too: which
// track or row is under the hand otherwise.
import { View } from 'nsh';
import { scoped } from '../scope';
import type { MoveTo } from './held-timing';

/** How near a seam (in points) the hand must be for a new track to be made there. */
export const SEAM = 6;

/** The line drawn on the seam a new track would go into, from the lanes' top (null: none). */
export const newTrackLine = scoped<number | null>(null);

/** The tracks' lanes from the top: where each starts. */
type Top = { top: number };

/** The place of a new track (counted from the bottom, as add_track's `at`) whose seam is under `y`, and where that
 * seam is drawn; null away from every seam. Above the top track counts as its seam; below the bottom one does not. */
export function seamAt(tops: readonly Top[], y: number): { at: number; y: number } | null {
  const n = tops.length;
  if (!n) return null;
  if (y < tops[0]!.top + SEAM) return { at: n, y: tops[0]!.top };
  for (let k = 1; k < n; k++) if (Math.abs(y - tops[k]!.top) <= SEAM) return { at: n - k, y: tops[k]!.top };
  return null;
}

/** The seam line, across the lanes. */
export function NewTrackLine() {
  return (
    <If when={newTrackLine() !== null}>
      <View
        class="absolute right-0 left-0 h-0.5 bg-primary"
        style={{ top: (newTrackLine() ?? 0) - 1, pointerEvents: 'none' }}
        testID="timeline-new-track-line"
      />
    </If>
  );
}

/** Where a held clip goes up or down: a track (or layer row), or a new track at a seam with the line drawn there. */
export type TrackTo = Pick<MoveTo, 'track' | 'dy' | 'newTrack'> & { line?: number };
/** A row of the lanes from the top: its id, height and whether it is locked (as a track, or as a layer). */
type Row = { id: string; height: number; locked: boolean; layerLocked: boolean };

/** The panel's rows as places: `trackAt` for a clip of row `from` dragged `dy` down (a clip lands on the track or row
 * under the middle of its lane, or on a new track at a seam), `rowAt` for an item dropped at `y` from the lanes' top. */
export function placesOf(shown: () => Row[], tracks: () => boolean, lane: number) {
  const tops = () => {
    let y = 0;
    return shown().map((r) => {
      const top = y;
      y += r.height;
      return { ...r, top };
    });
  };
  const trackAt = (from: string, dy: number): TrackTo => {
    const ts = tops();
    const me = ts.find((t) => t.id === from);
    if (!me) return { track: null, dy: 0 };
    const at = me.top + lane / 2 + dy;
    const seam = tracks() ? seamAt(ts, at) : null;
    if (seam) return { track: null, newTrack: seam.at, line: seam.y, dy: seam.y - lane / 2 - me.top };
    const to = ts.findLast((t) => t.top <= at) ?? ts[0]!;
    // a locked track takes nothing: the clip stays on its own (a locked layer's row is still passed: it is not changed)
    return to.id === from || to.locked ? { track: null, dy: 0 } : { track: to.id, dy: to.top - me.top };
  };
  const rowAt = (y: number): { row: string | null; locked: boolean; newTrack?: number } => {
    const ts = tops();
    const seam = tracks() ? seamAt(ts, y) : null;
    if (seam) return { row: null, locked: false, newTrack: seam.at };
    const r = ts.find((t) => y < t.top + t.height);
    return r ? { row: r.id, locked: r.locked || r.layerLocked } : { row: null, locked: false };
  };
  return { trackAt, rowAt };
}
