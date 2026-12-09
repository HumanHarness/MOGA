// Which element's values and keyframes the Studio shows and sets: a layer's tab's, else the element adjusted in the
// composition in front (调整, adjust.tsx). 调整 is turned on for a composition; while it is in front, the element picked
// alone there is the one adjusted, so another one picked is adjusted in its place, and nothing picked (or several)
// shows none until one is picked again ([decision](docs/decisions/studio.md#adjust-in-composition)).
import { composition, selection } from '../store';
import { scoped, scopedComputed } from '../scope';
import { elementsOf } from './feedback';
import { layerFocus, type LayerFocus } from './layer-focus';

const same = (a: LayerFocus | null, b: LayerFocus | null) => a?.composition === b?.composition && a?.scene === b?.scene && a?.layer === b?.layer;

/** The one element picked in a composition's tab, which 调整 would adjust. */
export const adjustable = scopedComputed<LayerFocus | null>(
  () => {
    const c = composition();
    if (!c || layerFocus()) return null;
    const picks = elementsOf(selection());
    if (picks.length !== 1) return null;
    return { composition: c, scene: picks[0]!.scene, layer: picks[0]!.layer };
  },
  { equals: same },
);

/** The composition 调整 is on for, or null. */
export const adjusting = scoped<string | null>(null);

/** The element adjusted in the composition in front: the one picked alone, while 调整 is on for it. Its values open
 * under its row in the element list, its chips and keyframes over the play bar. */
export const adjusted = scopedComputed(
  () => {
    const a = adjustable();
    return a && adjusting() === a.composition ? a : null;
  },
  { equals: same },
);

/** The element whose values and keyframes the Studio shows and sets: a layer's tab's, else the one adjusted in a
 * composition's tab (params.tsx asks element_params for it). */
export const valueFocus = scopedComputed(() => layerFocus() ?? adjusted(), { equals: same });
