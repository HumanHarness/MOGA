// Several layers picked at once (docs/decisions/nodes.md §7, the "Several" row; TB13, issue 1243): the transform they
// share, each value with whether it is the same in all of them or 混合, and what moving one of them writes. A value is
// shared when every picked layer writes it as a plain number (one written as keyframes or an expression has no single
// number to add to). A drag adds the same amount to each layer; a number typed sets each to it. Either is one
// set_tsx_attrs, so the layers move together in one write. Pure.
import type { TsxEl } from '../../core/tsx-tree.ts';
import { sourceOf, valueOf } from '../../core/tsx-values.ts';

/** A layer's own transform, in the order the header lists it. */
export const TRANSFORM = ['x', 'y', 'rotate', 'scale', 'opacity'] as const;

/** One transform value every picked layer writes as a number: each layer's, in the pick's order. */
export type Shared = { attr: string; values: { layer: string; n: number }[]; same: boolean };

const numberOf = (src: string | undefined) => {
  if (src === undefined) return null;
  const v = valueOf(src);
  return v.kind === 'number' ? v.n : null;
};

/** The transform values `layers` share, in TRANSFORM's order. */
export function sharedTransform(layers: TsxEl[]): Shared[] {
  if (!layers.length) return [];
  const out: Shared[] = [];
  for (const attr of TRANSFORM) {
    const values = layers.map((l) => ({ layer: l.id, n: numberOf(l.attrs[attr]) }));
    if (values.some((v) => v.n === null)) continue;
    const ns = values as { layer: string; n: number }[];
    out.push({ attr, values: ns, same: ns.every((v) => v.n === ns[0]!.n) });
  }
  return out;
}

/** The number the layers agree on, 0 when they do not. */
const baseOf = (s: Shared) => (s.same ? s.values[0]!.n : 0);

/** What is held on a shared value: an amount added (a drag) or a number set (typed), and the number it was drawn from. */
export type LayersDraft = { mode: 'add' | 'set'; v: number; from: number };
export const layersDraft = (s: Shared, mode: 'add' | 'set', v: number): LayersDraft => ({ mode, v, from: baseOf(s) });

/** The number the row shows. An amount counts from where the drag had it: the file has the write before the draft goes. */
export const sharedNow = (s: Shared, d: LayersDraft | undefined) => (!d ? baseOf(s) : d.mode === 'set' ? d.v : d.from + d.v);

/** A number as the file writes it: no float noise from adding. */
const tidy = (n: number) => +n.toFixed(4);

/** The value each layer is drawn with while a drag adds `by`. */
export const addedTo = (s: Shared, by: number) => s.values.map((v) => ({ layer: v.layer, n: tidy(v.n + by) }));

/** What a drag that added `by` writes: each layer's value moved by it, in one set_tsx_attrs. Nothing when it is 0. */
export function addSets(s: Shared, by: number): { element: string; attr: string; value: string }[] {
  if (!by) return [];
  return addedTo(s, by).map((v) => ({ element: v.layer, attr: s.attr, value: sourceOf({ kind: 'number', n: v.n }) }));
}

/** What a number typed writes: each layer set to it, leaving out those already there. */
export function setSets(s: Shared, n: number): { element: string; attr: string; value: string }[] {
  return s.values.filter((v) => v.n !== n).map((v) => ({ element: v.layer, attr: s.attr, value: sourceOf({ kind: 'number', n: tidy(n) }) }));
}
