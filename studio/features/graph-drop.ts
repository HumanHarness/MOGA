// One effect's box held over a wire of its layer's chain from Draw to Output lights that wire; letting go there moves
// the effect into the chain at that wire (docs/decisions/graph-view.md, core/node-edits.ts chainAfter). Kept apart
// from the box's drag in graph-view.tsx: what the hand is over, the wire it lights, and the one edit it writes.
import type { NodeEdit } from '../../core/node-edits.ts';
import type { TsxEl } from '../../core/tsx-tree.ts';
import { scoped } from '../scope';
import { aim } from './effect-aim';
import { insertAsk } from './graph-gesture';
import { BOX_W, HEAD_H, type Wire } from './graph-model';
import type { XY } from './graph-surface';
import { DROP_HIT, nearestWire, type Curve } from './graph-wires';
import { editTsx } from './tsx-open';

/** The chain wire a held effect's box is over, and what letting it go there writes. */
const dropInto = scoped<{ layer: string; wire: Wire; edit: NodeEdit } | null>(null);

/** The wire of `layer` lit for a drop, if a held box, or an effect card carried from the palette (effect-aim.ts), is
 * over one. */
export const dropWire = (layer: string): Wire | null => {
  if (dropInto()?.layer === layer) return dropInto()!.wire;
  const a = aim();
  return a?.surface === 'graph' && a.id === layer ? (a.wire ?? null) : null;
};

/** The box `node` of `layer` is held with its corner at `at`: light the chain wire under its head, if it would go there. */
export function dropOver(curves: Curve[], layer: TsxEl, node: string, at: XY): void {
  const near = nearestWire(curves, at.x + BOX_W / 2, at.y + HEAD_H / 2, DROP_HIT);
  const ask = near ? insertAsk(layer, node, near.wire) : null;
  dropInto.set(ask && near ? { layer: layer.id, wire: near.wire, edit: ask.edit } : null);
}

/** The hand let go (`write` true) or the drag stopped: write the move into the chain if a wire was lit. */
export function dropEnd(write: boolean): void {
  const into = dropInto();
  dropInto.set(null);
  if (into && write) void editTsx({ layer: into.layer, edit: into.edit });
}
