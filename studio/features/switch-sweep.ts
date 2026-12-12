// A drag down one of the timeline panel's switch columns (eye, solo, lock, sound), as in After Effects: the switch is
// set as the first row's press would set it, on every layer row the pointer passes, and written once when let go
// (set_layers on them all, one change). The rows come in the panel's order, a layer's keyframe rows under it (which
// have no switches). Pure, so it is tested alone (test/switch-sweep.test.ts).
// Design: docs/decisions/timeline.md#row-header.

/** A row of the panel, top first: a layer row's id (null for a row without switches: a keyframe row, a track) and its
 * height. */
export type Slot = { id: string | null; h: number };

/** The layer rows from `from` (its middle) to the row `dy` points below it (above when negative), both included. */
export function sweptRows(slots: readonly Slot[], from: string, dy: number): string[] {
  const i = slots.findIndex((s) => s.id === from);
  if (i < 0) return [];
  let top = 0;
  for (let k = 0; k < i; k++) top += slots[k]!.h;
  const y = top + slots[i]!.h / 2 + dy;
  let j = 0;
  let at = 0;
  while (j < slots.length - 1 && at + slots[j]!.h <= y) at += slots[j++]!.h;
  if (y < 0) j = 0;
  const [a, b] = i <= j ? [i, j] : [j, i];
  return slots.slice(a, b + 1).flatMap((s) => (s.id ? [s.id] : []));
}
