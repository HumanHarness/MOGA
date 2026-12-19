// A node picked in the graph view is a pick like an element on the frame or a clip on the timeline (docs/decisions/
// feedback.md#pick-toolbar): the same pick toolbar shows under it, its 批注 opens the same words, and the note is about
// the node after its layer (add_note node). The TSX pick (tsx-picked.ts) stays what the graph, code and tab column
// read; this follows it into the Studio's selection, and lets go of a node pick once the graph picks something else.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { playhead, selection } from '../store';
import { scopeEffect } from '../scope';
import { layerName } from './labels';
import { nodeIcon, nodeLabel } from './node-look';
import { tsxOpen } from './tsx-open';
import { layerAt } from './tsx-pick';
import { tsxPick } from './tsx-picked';
import type { IconName } from '../ui/icons';
import type { Label } from '../ui/labels';

/** One node of a layer's graph picked: the layer picked at the playhead, with the node its 批注 is about too. */
export function pickNode(layer: string, node: string) {
  const t = +untracked(playhead).toFixed(3);
  selection.set({
    scope: 'layer',
    scene: '',
    layer,
    from: t,
    to: t,
    picks: [{ scene: '', layer }],
    node,
    label: tr('pick.node', { layer: layerName(layer), node }),
  });
}

scopeEffect(() => {
  const p = tsxPick();
  untracked(() => {
    const s = selection();
    if (p.kind === 'node') {
      if (s?.node !== p.node || s.layer !== p.layer) pickNode(p.layer, p.node);
    } else if (s?.node) selection.set(null);
  });
});

/** A node of the file open in front, as its box in the graph is drawn: its kind's icon and the colour of what it gives
 * out (a box when it is not there). */
export function nodeLook(layer: string, node: string): { icon: IconName; look?: Label } {
  const n = layerAt(tsxOpen()?.tree, layer)?.children.find((c) => c.id === node);
  if (!n) return { icon: 'box' as IconName };
  const look = nodeLabel(n);
  return { icon: nodeIcon(n) as IconName, ...(look ? { look } : {}) };
}
