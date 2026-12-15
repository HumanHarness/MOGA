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

// A plain pick in the track tree already has its controls under the row.
// Match the pick itself so another click on the canvas still has its toolbar.
export const inlinePick = scoped<ReturnType<typeof selection>>(null);
const expanded = scoped<ReadonlyMap<string, LayerFocus>>(new Map());
const key = (row: LayerFocus) => JSON.stringify([row.composition, row.scene, row.layer]);
// Editing an expanded sibling changes the play bar's target without opening a selection toolbar over its fields.
const editing = scoped<{ row: LayerFocus; pick: ReturnType<typeof selection> } | null>(null);
export function focusValues(row: LayerFocus) {
  if (valuesOpen(row)) editing.set({ row, pick: selection() });
}
export function toggleValues(row: LayerFocus) {
  const next = new Map(expanded());
  if (!next.delete(key(row))) next.set(key(row), row);
  expanded.set(next);
  if (same(editing()?.row ?? null, row)) editing.set(null);
}
export const valuesOpen = (row: LayerFocus | null) => !!row && expanded().has(key(row));
export const adjusted = scopedComputed(
  () => {
    const current = composition(),
      group = openGroup();
    return (
      [...expanded().values()]
        .reverse()
        .find((row) => row.composition === current && row.scene === group && directElements().some((p) => p.layer === row.layer)) ?? null
    );
  },
  { equals: same },
);

/** The element whose values and keyframes the Studio shows and sets: a layer's tab's, else the one adjusted in a
 * composition's tab (params.tsx asks element_params for it). */
export const valueFocus = scopedComputed(
  () => {
    const tl = timeline();
    const c = composition();
    if (!tl || !c || tl.composition !== c) return null;
    const group = openGroup();
    if (group === null) return layerFocus();
    const focus = editing();
    const explicit =
      focus &&
      focus.pick === selection() &&
      focus.row.composition === c &&
      focus.row.scene === group &&
      valuesOpen(focus.row) &&
      directElements().some((p) => p.layer === focus.row.layer)
        ? focus.row
        : null;
    const element = explicit ?? adjustable() ?? adjusted();
    if (element) return tl.compositions?.some((g) => g.id === element.layer && g.shared) ? null : element;
    if (elementsOf(selection()).length) return null;
    const hasCamera = group ? tl.compositions?.find((g) => g.id === group)?.camera : tl.camera;
    return hasCamera ? { composition: c, scene: group, layer: group + '@camera' } : null;
  },
  { equals: same },
);
