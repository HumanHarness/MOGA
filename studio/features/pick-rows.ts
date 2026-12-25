// Layers picked in the element list are what is picked everywhere (docs/decisions/studio.md#selection-model): the frame
// outlines them, the pick toolbar and the keys (删除, 隐藏, 批注) are about them, and the graph and the keyframes read them.
import { untracked } from 'nsh';
import { selection } from '../store';
import { picksOf, pickMany } from './feedback';
import { tsxOpen } from './tsx-open';
import { layersNamed, layersPick, pickedLayers } from './tsx-pick';
import { pickedNode as nodePicked } from './node-pick';
import { pickLetGo, pickTsx, tsxPick } from './tsx-picked';

/** The layers of the file in front picked on the frame, on the timeline or here. */
const framed = () =>
  layersNamed(
    tsxOpen()?.tree,
    picksOf(selection()).map((p) => p.layer),
  );

/** The layers whose rows are lit: those, or the ones picked in the graph; none while a node or a wire is picked, or
 * once the pick was let go of. */
export function rowsPicked(): string[] {
  if (nodePicked() || pickLetGo()) return [];
  const pick = tsxPick();
  const ids = framed();
  return ids.length ? ids : pick.kind === 'layer' ? [pick.layer] : pickedLayers(pick);
}

/** A right click on a row: its layer is picked, unless it is among those picked already, which the menu is then about. */
export function pickForMenu(id: string) {
  if (untracked(nodePicked) || !untracked(framed).includes(id)) pickRows([id]);
}

/** Picks these layers and nothing else; none lets everything go. `together` keeps one as a pick of several (its graph
 * stays the composition's). */
export function pickRows(ids: string[], together = ids.length > 1) {
  pickMany(ids.map((layer) => ({ scene: '', layer })));
  pickTsx(together || !ids.length ? layersPick(ids) : { kind: 'layer', layer: ids[0]! });
}
