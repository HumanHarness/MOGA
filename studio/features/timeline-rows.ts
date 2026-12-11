// The timeline panel's rows (timeline-panel.tsx): the open composition's tracks, or its layers, top first, each with its
// clips on the composition's clock (timeline_rows), read with every refresh of the store. `version` is the project's
// head as they were read: a trim dragged on them is written against it (held-timing.ts), so a change made meanwhile by
// an agent or another device is refused rather than written over.
import { rpc } from '../api';
import type { TimelineRows } from '../../core/timeline-edit-rpc.ts';
import { here, scoped } from '../scope';

export const rows = scoped<TimelineRows | null>(null);

/** Reads composition `name`'s rows (none: no rows); `current` says whether the read is still the window's latest. */
export async function loadRows(name: string, current: () => boolean, w = here()) {
  const r = name ? await rpc('timeline_rows', { composition: name }, w).catch(() => null) : null;
  if (current()) w.run(() => rows.set(r));
}
