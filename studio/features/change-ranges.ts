// Where compare mode's change plays differently, as the play bar draws it: each unit's stretch on screen in its status's
// colour, added green, removed red, changed amber (diff-status.ts DIFF_LOOK), the before side's where it is lined up with
// the after side. What only moved along with time put in or cut out before it plays the same and is left out.

export type RangeStatus = 'added' | 'removed' | 'changed';
export type ChangeRange = { from: number; to: number; status: RangeStatus };
/** What of a unit (api.ts Unit) the ranges read: kept to the fields, so the server's tests can call it too. */
type Place = { start: number; end: number };
export type RangeUnit = { status: 'added' | 'removed' | 'changed'; layer?: string; before?: Place; after?: Place; follows?: true };

/** The clips of a track composition put on another track, by where they are now, each with where it was. One is written
 * there and taken out here, under the same id of its own after its track's: `words/slogan`, `marks/slogan`. */
export function trackMoves(gone: Iterable<string>, came: Iterable<string>): Map<string, string> {
  const own = (id: string) => id.slice(id.indexOf('/') + 1);
  const was = new Map([...gone].map((id) => [own(id), id]));
  const out = new Map<string, string>();
  for (const id of came) {
    const from = was.get(own(id));
    if (from === undefined) continue;
    was.delete(own(id));
    out.set(id, from);
  }
  return out;
}

/** Drawn in this order, so a removal or an addition over a stretch that also changed stays seen. */
const ORDER: Record<RangeStatus, number> = { changed: 0, added: 1, removed: 2 };

/** The stretches of `units` on the playhead's clock, a moment of the before side at `on` it (as is: both on one clock;
 * `end`: a stretch's end), one status each, joined where they touch or overlap and sorted to be drawn. `tracks`: they
 * are a track composition's, where a clip put on another track is one change, where it plays now. */
export function changeRanges(units: RangeUnit[], on: (t: number, end?: boolean) => number = (t) => t, tracks = false): ChangeRange[] {
  const ids = (status: RangeStatus) => units.flatMap((u) => (u.status === status && u.layer ? [u.layer] : []));
  const moves = tracks ? trackMoves(ids('removed'), ids('added')) : new Map<string, string>();
  const left = new Set(moves.values());
  const raw = units.flatMap((u): ChangeRange[] => {
    if (u.follows || (u.status === 'removed' && u.layer && left.has(u.layer))) return [];
    const out: ChangeRange[] = [];
    if (u.after) out.push({ from: u.after.start, to: u.after.end, status: u.status === 'added' && !(u.layer && moves.has(u.layer)) ? 'added' : 'changed' });
    else if (u.before) out.push({ from: on(u.before.start), to: on(u.before.end, true), status: 'removed' });
    return out;
  });
  const sorted = raw.filter((r) => r.to > r.from).sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.from - b.from);
  const out: ChangeRange[] = [];
  for (const r of sorted) {
    const last = out.at(-1);
    if (last && last.status === r.status && r.from <= last.to + 1e-6) last.to = Math.max(last.to, r.to);
    else out.push({ ...r });
  }
  return out;
}
