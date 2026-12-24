// A new track made by a drop (docs/decisions/timeline.md §7.3, issue 2166): on a track composition, a clip, a library
// item or a file carried to the line between two tracks, or above the top one, shows a line there; let go, a track is
// added at that place and takes it, in the same change (move_elements or add_elements with new_track).

/** How near the line between two tracks (points, up or down) the hand makes a new track rather than landing on one. */
export const NEW_TRACK_PX = 6;

/** A row down the lanes as the panel lays it out, top first: where its top and bottom are, and whether it is a track. */
export type RowSpan = { top: number; bottom: number; track: boolean };

/** Where a new track would go for a point `y` down the lanes: its place counted from the bottom (add_track's at) and
 * the line it is drawn on; null when `y` is on a track, away from the lines between them. Above the top track (or within
 * NEW_TRACK_PX of its top) it goes on top; between two tracks, between them. Under the bottom track nothing: a track
 * under track 1 is made from its menu, so a drag that runs past the last lane does not make one unseen. */
export function newTrackAt(rows: readonly RowSpan[], y: number): { place: number; line: number } | null {
  const tracks = rows.filter((r) => r.track);
  const n = tracks.length;
  if (!n) return null;
  if (y < tracks[0]!.top + NEW_TRACK_PX) return { place: n, line: tracks[0]!.top };
  for (let k = 1; k < n; k++) {
    const line = tracks[k]!.top;
    if (Math.abs(y - line) <= NEW_TRACK_PX) return { place: n - k, line };
  }
  return null;
}

/** A row as rowsUnder reads it: its span, its id, its lane's height, whether it is a locked track and whether it is a locked layer. */
export type RowAt = RowSpan & { id: string; h: number; locked: boolean; layerLocked: boolean };

/** What is under the hand on the lanes, from the rows' spans (top first). `trackAt`: where a clip of row `from` dragged
 * `dy` points down goes: the track (track composition) or layer row (layer composition, the row it takes in draw order)
 * under the hand and how far down its lane is, or in a track composition near the line between two tracks or above the
 * top one a new track there. `rowAt`: the row under a point `y` down the lanes, or a new track there, for a drop. */
export function rowsUnder(spans: () => RowAt[]) {
  const trackAt = (from: string, dy: number): { track: string | null; dy: number; newTrack?: number; line?: number } => {
    const ts = spans();
    const me = ts.find((t) => t.id === from);
    if (!me) return { track: null, dy: 0 };
    const at = me.top + me.h / 2 + dy;
    const gap = me.track ? newTrackAt(ts, at) : null;
    if (gap) return { track: null, dy: gap.line - me.top - me.h / 2, newTrack: gap.place, line: gap.line };
    const to = ts.findLast((t) => t.top <= at) ?? ts[0]!;
    // a locked track takes nothing: the clip stays on its own (a locked layer's row is still passed: it is not changed)
    return to.id === from || to.locked ? { track: null, dy: 0 } : { track: to.id, dy: to.top - me.top };
  };
  const rowAt = (y: number): { row: string | null; locked: boolean; newTrack?: number; line?: number; top?: number; h?: number } => {
    const ts = spans();
    const gap = newTrackAt(ts, y);
    if (gap) return { row: null, locked: false, newTrack: gap.place, line: gap.line };
    const r = ts.find((t) => y < t.bottom);
    return r ? { row: r.id, locked: r.locked || r.layerLocked, top: r.top, h: r.h } : { row: null, locked: false };
  };
  return { trackAt, rowAt };
}
