// An effect card carried from the palette over a layer's graph (VeReach, 2026-12-20): let go over a wire of the chain
// from Draw to Output, the effect goes into the chain there, after the picture the wire comes from, as a box let go on
// a wire does (graph-drop.ts); the wire is lit and a + shows on it while the card is over it. Let go elsewhere on the
// graph, it goes at the chain's end, as the palette's Enter puts it. A layer that cannot take it says so (effect-drop-cue.tsx).
import type { TsxEl } from '../../core/tsx-tree.ts';
import { spliceFits } from './graph-gesture';
import type { ViewCtl } from './graph-surface';
import { DROP_HIT, nearestWire, type Curve } from './graph-wires';
import { effectDropAt } from './palette-effects';

/** The graph's view as a place to drop a card on: `curves` are its wires as drawn, in the graph's points. */
export function graphEffectDrop(layer: () => TsxEl, ctl: ViewCtl, curves: () => Curve[]) {
  return effectDropAt('graph', () => layer().id, {
    aimAt: (x, y) => {
      // the view's points to the graph's, as the surface's own hand reads them (graph-surface.tsx)
      const near = nearestWire(curves(), (x + ctl.pan().x) / ctl.zoom(), (y + ctl.pan().y) / ctl.zoom(), DROP_HIT);
      const wire = near && spliceFits(layer(), near.wire) ? near.wire : undefined;
      return { id: layer().id, after: wire?.from, wire };
    },
  });
}
