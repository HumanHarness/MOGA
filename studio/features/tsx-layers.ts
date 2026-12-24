// Several layers picked at once (docs/decisions/nodes.md §7, the "Several" row; TB13, issue 1243; every value, #2438):
// the values they share, each with whether it is the same in all of them or 混合, and what changing one of them writes.
// A value is shared when every picked layer writes it, and writes it plainly: a number, a colour, a switch or a word
// (one written as keyframes or an expression has no single value to show or add to). The transform comes first, then
// the other numbers, then colours, switches and words, each by name: a caption's size and font beside its place. A drag
// adds the same amount to each layer; a number typed, a colour or a word picked sets each to it. Either is one
// set_tsx_attrs, so the layers change together in one write and one undo. What names a layer and when it plays (its id,
// start, duration) and its own words (text) differ by nature and are left out. Pure.
import { trackKind } from '../../core/tsx-inputs.ts';
import type { TsxEl, TsxTree } from '../../core/tsx-tree.ts';
import { sourceOf, valueOf } from '../../core/tsx-values.ts';

/** A layer's own transform, in the order the header lists it. */
export const TRANSFORM = ['x', 'y', 'rotate', 'scale', 'opacity'] as const;

/** One number every picked layer writes plainly: each layer's, in the pick's order. */
export type Shared = { attr: string; values: { layer: string; n: number }[]; same: boolean };

const numberOf = (src: string | undefined) => {
  if (src === undefined) return null;
  const v = valueOf(src);
  return v.kind === 'number' ? v.n : null;
};

/** Each of `attrs` that every one of `layers` writes as a number, in `attrs`' order. */
function numbers(layers: TsxEl[], attrs: readonly string[]): Shared[] {
  if (!layers.length) return [];
  const out: Shared[] = [];
  for (const attr of attrs) {
    const values = layers.map((l) => ({ layer: l.id, n: numberOf(l.attrs[attr]) }));
    if (values.some((v) => v.n === null)) continue;
    const ns = values as { layer: string; n: number }[];
    out.push({ attr, values: ns, same: ns.every((v) => v.n === ns[0]!.n) });
  }
  return out;
}

/** The transform values `layers` share, in TRANSFORM's order. */
export const sharedTransform = (layers: TsxEl[]): Shared[] => numbers(layers, TRANSFORM);

/** What names a layer, when it plays and what it says: each layer's own, never set on several at once. */
const OWN = new Set(['id', 'start', 'duration', 'end', 'in', 'out', 'text', 'track']);

/** Every attribute each of `layers` writes, but the transform and what is each layer's own, by name. */
function commonAttrs(layers: TsxEl[]): string[] {
  const [first, ...rest] = layers;
  if (!first) return [];
  const skip = new Set<string>([...TRANSFORM, ...OWN]);
  return Object.keys(first.attrs)
    .filter((a) => !skip.has(a) && rest.every((l) => l.attrs[a] !== undefined))
    .sort();
}

/** Every number `layers` share: the transform in its order, then the others by name. */
export const sharedNumbers = (layers: TsxEl[]): Shared[] => [...sharedTransform(layers), ...numbers(layers, commonAttrs(layers))];

/** A colour, a switch or a word every picked layer writes: each layer's, in the pick's order. */
export type Fixed = { attr: string; kind: 'color' | 'switch' | 'text'; values: { layer: string; v: string | boolean }[]; same: boolean };

/** A value as one of Fixed's kinds: a colour token (a word in the file) is a colour where the attribute is one. */
function plain(tree: TsxTree, el: TsxEl, attr: string): { kind: Fixed['kind']; v: string | boolean } | null {
  const src = el.attrs[attr]!;
  const v = valueOf(src);
  if (v.kind === 'color' || (v.kind === 'text' && trackKind(tree, el, attr, src) === 'color'))
    return { kind: 'color', v: v.kind === 'color' ? v.color : v.text };
  return v.kind === 'switch' ? { kind: 'switch', v: v.on } : v.kind === 'text' ? { kind: 'text', v: v.text } : null;
}

/** The colours, switches and words `layers` share, by name; one written as another kind in some layer is left out. */
export function sharedFixed(tree: TsxTree, layers: TsxEl[]): Fixed[] {
  const out: Fixed[] = [];
  for (const attr of commonAttrs(layers)) {
    const each = layers.map((l) => ({ layer: l.id, p: plain(tree, l, attr) }));
    const kind = each[0]!.p?.kind;
    if (!kind || each.some((x) => x.p?.kind !== kind)) continue;
    const values = each.map((x) => ({ layer: x.layer, v: x.p!.v }));
    out.push({ attr, kind, values, same: values.every((x) => x.v === values[0]!.v) });
  }
  return out;
}

/** What a colour, switch or word picked writes: each layer set to it, leaving out those already there. */
export function fixedSets(f: Fixed, v: string | boolean): { element: string; attr: string; value: string }[] {
  const value = sourceOf(
    f.kind === 'switch'
      ? { kind: 'switch', on: v as boolean }
      : f.kind === 'color'
        ? { kind: 'color', color: v as string }
        : { kind: 'text', text: v as string },
  );
  return f.values.filter((x) => x.v !== v).map((x) => ({ element: x.layer, attr: f.attr, value }));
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
