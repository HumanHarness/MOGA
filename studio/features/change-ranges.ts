// Where compare mode's change plays differently, as the play bar draws it: each unit's stretch on screen in its status's
// colour, added green, removed red, changed amber (diff-status.ts DIFF_LOOK), with the before side shifted when it is
// lined up by entrance or by the changes.

export type RangeStatus = 'added' | 'removed' | 'changed';
export type ChangeRange = { from: number; to: number; status: RangeStatus };
/** What of a unit (api.ts Unit) the ranges read: kept to the fields, so the server's tests can call it too. */
type Place = { start: number; end: number };
export type RangeUnit = { status: 'added' | 'removed' | 'changed'; before?: Place; after?: Place };

/** Drawn in this order, so a removal or an addition over a stretch that also changed stays seen. */
const ORDER: Record<RangeStatus, number> = { changed: 0, added: 1, removed: 2 };

/** The stretches of `units` on the playhead's clock, the before side played `delta` seconds later than the after side
 * (0: both on one clock), one status each, joined where they touch or overlap and sorted to be drawn. */
export function changeRanges(units: RangeUnit[], delta = 0): ChangeRange[] {
  const raw = units.flatMap((u): ChangeRange[] => {
    const out: ChangeRange[] = [];
    if (u.after) out.push({ from: u.after.start, to: u.after.end, status: u.status === 'added' ? 'added' : 'changed' });
    else if (u.before) out.push({ from: u.before.start - delta, to: u.before.end - delta, status: 'removed' });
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

/** Where a unit's change starts playing on the shared clock. */
export const changeStart = (u: RangeUnit): number | null => u.after?.start ?? u.before?.start ?? null;
