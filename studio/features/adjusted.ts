import { composition, selection, timeline } from '../store';
import { scoped, scopedComputed } from '../scope';
import { elementsOf } from './feedback';
import { directElements, layerFocus, openGroup, type LayerFocus } from './layer-focus';

const same = (a: LayerFocus | null, b: LayerFocus | null) => a?.composition === b?.composition && a?.scene === b?.scene && a?.layer === b?.layer;

/** The one element picked in a composition's tab, which 调整 would adjust. */
export const adjustable = scopedComputed<LayerFocus | null>(
  () => {
    const c = composition();
    if (!c || openGroup() === null) return null;
    const picks = elementsOf(selection());
    if (picks.length !== 1) return null;
    return { composition: c, scene: picks[0]!.scene, layer: picks[0]!.layer };
  },
  { equals: same },
);

const expanded = scoped<LayerFocus | null>(null);

export function toggleValues(row: LayerFocus) {
  expanded.set(same(expanded(), row) ? null : row);
}

/** Disclosure belongs to a row in this composition, independently of what is selected. */
export const adjusted = scopedComputed(
  () => {
    const row = expanded();
    return row && row.composition === composition() && directElements().some((p) => p.layer === row.layer) ? row : null;
  },
  { equals: same },
);

export const valuesOpen = (row: LayerFocus | null) => !!row && same(row, adjusted());

/** The element whose values and keyframes the Studio shows and sets: a layer's tab's, else the one adjusted in a
 * composition's tab (params.tsx asks element_params for it). */
export const valueFocus = scopedComputed(
  () => {
    const tl = timeline();
    const c = composition();
    if (!tl || !c || tl.composition !== c) return null;
    const group = openGroup();
    if (group === null) return layerFocus();
    const element = adjusted();
    if (element) return tl.compositions?.some((g) => g.id === element.layer && g.shared) ? null : element;
    if (elementsOf(selection()).length) return null;
    const hasCamera = group ? tl.compositions?.find((g) => g.id === group)?.camera : tl.camera;
    return hasCamera ? { composition: c, scene: group, layer: group + '@camera' } : null;
  },
  { equals: same },
);
