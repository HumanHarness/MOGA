// The rows compare mode's timeline lays out (docs/decisions/timeline.md#compare): both versions of the composition the
// tab compares, read once per comparison and marked with what the change did to each layer or clip (compare-marks.ts),
// and how the before side is lined up with the after side.
import { batch } from 'nsh';
import { shiftedTo, type Shift } from '../../core/time-shift.ts';
import type { TimelineRows } from '../../core/timeline-edit-rpc.ts';
import { rpc } from '../api';
import { knownChanges } from '../changes-read';
import { here, perScope, scoped, scopedComputed } from '../scope';
import { versions } from '../store';
import { markRows, type MarkRow } from './compare-marks';
import { comparing, stepUnits, target, units } from './diff-status';
import { changes, keyOf } from './review';
import { rows } from './timeline-rows';

/** How the before side plays beside the after side: on the same content (time the change put in is waited through, time
 * it cut out is skipped), from each side's own entrance of the element looked at, or at the same clock time. */
export const align = scoped<'content' | 'element' | 'clock'>('content');
/** The time the change put in and cut out of the composition shown. */
export const shifts = (): readonly Shift[] => {
  const t = target();
  return (t && !t.grid && t.composition && changes()[keyOf(t.from, t.to)]?.shifts?.[t.composition]) || [];
};
/** The same, while the two sides are lined up by content: what the before side's clock and old places go by. */
export const contentShifts = (): readonly Shift[] => (align() === 'content' ? shifts() : []);

type Read = { key: string; before: TimelineRows; after: TimelineRows };
const read = scoped<Read | null>(null);
/** The comparison whose rows could not be read. */
const failed = scoped('');
/** Whether the timeline compares: a composition's two versions, not versions side by side in a grid. */
export const timelineCompares = () => comparing() && !!target()?.composition && !target()?.grid;
type Asked = { composition: string; from: string; to: string };
/** The comparison on the tab, as its rows are read: again when the project changes under a comparison with it as it is
 * now; empty while there is none. */
export const askedRows = () => {
  const t = target();
  if (!t || !timelineCompares()) return '';
  const asked: Asked & { head?: string } = {
    composition: t.composition!,
    from: t.from,
    to: t.to,
    ...(t.to === 'now' ? { head: versions()[0]?.id ?? '' } : {}),
  };
  return JSON.stringify(asked);
};
/** What was read, while it is the tab's comparison: one with the project as it is now stays while it is read again. */
const shown = () => {
  const [r, now] = [read(), askedRows()];
  if (!r || !now) return null;
  const [a, b] = [JSON.parse(r.key) as Asked, JSON.parse(now) as Asked];
  return a.composition === b.composition && a.from === b.from && a.to === b.to ? r : null;
};
export const compareState = () => (shown() ? 'ready' : failed() && failed() === askedRows() ? 'failed' : 'loading');
const reads = perScope(() => ({ latest: 0 }));
/** Reads both versions' rows of a comparison (askedRows) and what the change did; only the newest read shows. */
export async function readCompared(key: string) {
  if (!key) return;
  const w = here();
  const own = reads(w);
  const n = ++own.latest;
  const { composition, from, to } = JSON.parse(key) as Asked;
  const side = (version: string) => rpc('timeline_rows', { composition, ...(version === 'now' ? {} : { version }) }, w);
  // without what the change did, no row has a mark and all are left out as if nothing changed (#3119)
  const [rowsRead, did] = await Promise.all([Promise.all([side(from), side(to)]).catch(() => null), knownChanges(from, to)]);
  if (n !== own.latest) return;
  const got = did && rowsRead;
  w.run(() =>
    batch(() => {
      failed.set(got ? '' : key);
      read.set(got && { key, before: got[0], after: got[1] });
    }),
  );
}

/** The rows of the comparison, top first, each with its marks. */
export const marked = scopedComputed((): MarkRow[] => {
  const r = shown();
  return r ? markRows(r.before, r.after, stepUnits(), units(), shifts()) : [];
});
export const compareLayout = () => shown()?.after.layout ?? 'layers';
/** The rows of both versions as the lanes draw them: their clock runs over what was removed too. */
const compared = scopedComputed((): TimelineRows | null => {
  const r = shown();
  if (!r) return null;
  const all = marked().map((x) => ({ ...x.row, clips: x.marks.flatMap((m) => (m.after ? [m.after.clip] : [])) }));
  return { ...r.after, rows: all, duration: Math.max(r.after.duration, shiftedTo(contentShifts(), r.before.duration, true)) };
});
/** The rows the lanes draw, by which their clock runs: the compared versions', or the open composition's. */
export const laneRows = () => compared() ?? rows();
