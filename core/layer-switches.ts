// The timeline's layer row switches as a composition draws them (docs/decisions/timeline.md#row-header): an element
// turned off is neither drawn nor heard, and while an element of its list is solo only the solo ones are. compile
// (core.ts) keeps such a layer, marked off, so what reads the document (its values, its window) still finds it, and
// layerLive leaves it out of the stage and the frame keys; its sound is not added. muted leaves out only its sound.
import type { Layer } from './types.ts';

/** Whether each element of a list is left out by the switches. */
export function leftOut(elements: readonly Layer[]): (l: Layer) => boolean {
  const solo = elements.some((l) => l.solo && !l.off);
  return (l) => !!l.off || (solo && !l.solo);
}

/** A compiled layer's fields without the document's switches: they decide whether it is drawn, never how. */
export function withoutSwitches<T extends Partial<Layer>>(l: T): T {
  const { off: _o, solo: _s, muted: _m, locked: _l, ...rest } = l;
  return rest as T;
}
