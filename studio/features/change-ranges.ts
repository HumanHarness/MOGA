// Where compare mode's change plays differently, as the play bar draws it: each unit's stretch on screen in its status's
// colour, added green, removed red, changed amber (diff-status.ts DIFF_LOOK), the before side's where it is lined up with
// the after side. What only moved along with time put in or cut out before it plays the same and is left out.

export type RangeStatus = 'added' | 'removed' | 'changed';
export type ChangeRange = { from: number; to: number; status: RangeStatus };
/** What of a unit (api.ts Unit) the ranges read: kept to the fields, so the server's tests can call it too. */
type Place = { start: number; end: number };
export type RangeUnit = { status: 'added' | 'removed' | 'changed'; before?: Place; after?: Place; follows?: true };

/** Drawn in this order, so a removal or an addition over a stretch that also changed stays seen. */
const ORDER: Record<RangeStatus, number> = { changed: 0, added: 1, removed: 2 };

/** The stretches of `units` on the playhead's clock, a moment of the before side at `on` it (as is: both on one clock;
 * `end`: a stretch's end), one status each, joined where they touch or overlap and sorted to be drawn. */
export function changeRanges(units: RangeUnit[], on: (t: number, end?: boolean) => number = (t) => t): ChangeRange[] {
  const raw = units.flatMap((u): ChangeRange[] => {
    if (u.follows) return [];
    const out: ChangeRange[] = [];
    if (u.after) out.push({ from: u.after.start, to: u.after.end, status: u.status === 'added' ? 'added' : 'changed' });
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
