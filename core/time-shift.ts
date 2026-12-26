// Time a change put in or cut out of a composition: everything after it moved by as much, only in time, and is not a
// change a person has to look at (it follows). Read off where the clips stood before and after, and used three ways: a
// unit that only follows is marked so (ops/review.ts), a moment after the change is found before it (compare mode's
// before frame waits through time put in), and an old place is drawn where it would be now. Pure.
import { SAME } from './tsx-time.ts';

/** `by` seconds put in (positive) or cut out (negative) at `at`, on the composition's clock before the change. Time cut
 * out is `at` to `at - by`. A list of them is in order of `at`, and they do not overlap. */
export type Shift = { at: number; by: number };

/** Where a clip is: its lane (its track; layers have none, they are all in one), start and end in seconds. */
export type ClipPlace = { id: string; lane: string; start: number; end: number };

const near = (a: number, b: number) => Math.abs(a - b) < SAME;
const round = (t: number) => +t.toFixed(6);

/** Where a moment before the change is after it. A clip's end that sits right where time was put in stays there, its
 * start moves on (`end`); a moment that was cut out is where the cut is. */
export function shiftedTo(shifts: readonly Shift[], t: number, end = false): number {
  let out = t;
  for (const s of shifts) {
    if (s.by > 0) out += t > s.at + SAME || (!end && near(t, s.at)) ? s.by : 0;
    else out -= Math.max(0, Math.min(-s.by, t - s.at));
  }
  return round(out);
}

/** The moment before the change that shows what `t` after it does. Inside time put in there is none: it waits at the
 * moment the time was put in (`waiting`). */
export function shiftedFrom(shifts: readonly Shift[], t: number): { t: number; waiting: boolean } {
  let sum = 0;
  for (const s of shifts) {
    const at = s.at + sum;
    if (t < at - SAME) break;
    if (s.by > 0 && t < at + s.by - SAME) return { t: s.at, waiting: true };
    sum += s.by;
  }
  return { t: round(t - sum), waiting: false };
}

type Stretch = Pick<ClipPlace, 'start' | 'end'>;

/** Whether a clip only follows the shifts: it is where they take it, and nothing it showed was cut out. One that runs
 * across time put in or cut out (music under the whole of it) follows too, longer or shorter by as much; one whose own
 * start or end was in what was cut out is what was cut. */
export function follows(shifts: readonly Shift[], before: Stretch, after: Stretch): boolean {
  if (near(before.start, after.start) && near(before.end, after.end)) return false;
  if (!near(after.start, shiftedTo(shifts, before.start)) || !near(after.end, shiftedTo(shifts, before.end, true))) return false;
  const cut = (t: number, from: number, to: number) => t > from + SAME && t < to - SAME;
  return !shifts.some((s) => s.by < 0 && (cut(before.start, s.at - SAME, s.at - s.by) || cut(before.end, s.at, s.at - s.by + 3 * SAME)));
}

/** What could have put time in or cut it out: a clip added, removed, or made longer or shorter, each at the moment
 * before the change where the time went. An added clip only has a place after it (`added`). */
type Cause = Shift & { added?: true };
function causes(before: Map<string, ClipPlace>, after: Map<string, ClipPlace>): Cause[] {
  const out: Cause[] = [];
  for (const [id, b] of before) {
    const a = after.get(id);
    if (!a) out.push({ at: b.start, by: b.start - b.end });
    else {
      const by = a.end - a.start - (b.end - b.start);
      if (!near(by, 0)) out.push({ at: by > 0 ? b.end : b.end + by, by });
    }
  }
  for (const [id, a] of after) if (!before.has(id)) out.push({ at: a.start, by: a.end - a.start, added: true });
  return out;
}

/**
 * The time a change put in and cut out, from where the clips stood on each side. Clips as long as before are read in
 * order of time: where they start to be off by another amount, time went in or out, when
 * - something accounts for that amount: a clip added, removed or trimmed by as much there, the composition's own length,
 *   or on tracks two clips that moved together (a gap put in or closed), and
 * - no later clip on the same lanes stayed: one clip moved by hand leaves its neighbours where they are.
 */
export function shiftsBetween(
  before: readonly ClipPlace[],
  after: readonly ClipPlace[],
  length: { before: number; after: number },
  tracks: boolean,
): Shift[] {
  const was = new Map(before.map((c) => [c.id, c]));
  const is = new Map(after.map((c) => [c.id, c]));
  const kept = before
    .flatMap((b) => {
      const a = is.get(b.id);
      return a && near(a.end - a.start, b.end - b.start) ? [{ lane: b.lane, start: b.start, off: a.start - b.start }] : [];
    })
    .sort((x, y) => x.start - y.start);
  const why = causes(was, is);
  const out: Shift[] = [];
  let sum = 0;
  let from = 0;
  for (const [k, c] of kept.entries()) {
    const by = c.off - sum;
    if (near(by, 0)) continue;
    const later = kept.slice(k);
    const moved = later.filter((x) => near(x.off, c.off));
    const lanes = new Set(moved.map((x) => x.lane));
    if (later.some((x) => near(x.off, sum) && lanes.has(x.lane))) continue;
    // the nearest cause at or before this clip, after the last shift
    const at = why
      .filter((w) => near(w.by, by))
      .map((w) => (w.added ? w.at - sum : w.at))
      .filter((t) => t >= from - SAME && t + Math.max(0, -by) <= c.start + SAME)
      .sort((x, y) => y - x)[0];
    const lengthened = near(length.after - length.before, by);
    if (at === undefined && !lengthened && !(tracks && moved.length > 1)) continue;
    const start = Math.max(from, at ?? c.start + Math.min(0, by));
    out.push({ at: round(start), by: round(by) });
    sum = c.off;
    from = start + Math.max(0, -by);
  }
  return out;
}
