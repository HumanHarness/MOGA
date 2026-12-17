// The timeline panel's rows (timeline-panel.tsx): the open composition's tracks, or its layers, top first, each with its
// clips on the composition's clock (timeline_rows), read with every refresh of the store. `version` is the project's
// head as they were read: a trim dragged on them is written against it (held-timing.ts), so a change made meanwhile by
// an agent or another device is refused rather than written over.
import type { RpcInput, RpcName } from '../../core/operation-rpc.ts';
import { rpc } from '../api';
import type { ElementParams } from '../../core/params.ts';
import type { TimelineRows } from '../../core/timeline-edit-rpc.ts';
import { here, scoped } from '../scope';

export const rows = scoped<TimelineRows | null>(null);
export const rowsOf = scoped('');

/** How a layer is open: every value it can animate (its chevron), or those with keyframes (its keyframe chip). */
export type Opened = 'all' | 'keyed';
/** The layers open on the panel, by element id. */
export const opened = scoped<Record<string, Opened>>({});
/** The values of the open layers, by element id, as element_params last read them (timeline-keys.tsx). */
export const keyParams = scoped<Record<string, ElementParams>>({});

/** Reads composition `name`'s rows (none: no rows), and the values of its open layers with them; `current` says
 * whether the read is still the window's latest. */
export async function loadRows(name: string, current: () => boolean, w = here()) {
  const ids = Object.keys(w.run(opened));
  const [r] = await Promise.all([
    name ? rpc('timeline_rows', { composition: name }, w).catch(() => null) : null,
    name && ids.length ? loadKeys(name, ids, w) : null,
  ]);
  if (current())
    w.run(() => {
      rowsOf.set(name);
      rows.set(r);
    });
}

/** Reads the values of layers `ids` of composition `name` (after the rows are read, and when one is opened). */
export async function loadKeys(name: string, ids: readonly string[], w = here()) {
  const read = await Promise.all(
    ids.map((element) =>
      rpc('element_params', { composition: name, element }, w).then(
        (p) => [element, p as ElementParams] as const,
        () => null,
      ),
    ),
  );
  w.run(() => keyParams.set({ ...keyParams(), ...Object.fromEntries(read.filter((x) => x !== null)) }));
}

export function cameraCuts() {
  const data = rows();
  if (!data) return [];
  return [...new Set(data.rows.flatMap((r) => r.tsx?.filming?.flat() ?? []).filter((f) => f < Math.round(data.duration * data.fps)))]
    .sort((a, b) => a - b)
    .map((f) => f / data.fps);
}

/** A menu supplies the operation and its own arguments. The row adds the composition and its current version. */
export type RowEdit<N extends RpcName> = { [K in N]: [op: K, input: Omit<RpcInput<K>, 'composition' | 'base'>, window?: ReturnType<typeof here>] }[N];
