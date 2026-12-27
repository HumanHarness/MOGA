// A node picked in the graph view is a pick like an element on the frame or a clip on the timeline (docs/decisions/
// feedback.md#pick-toolbar): the same pick toolbar shows under it, its 批注 opens the same words, and the note is about
// the node after its layer (add_note node). The TSX pick (tsx-picked.ts) stays what the graph, code and tab column
// read; pickTsx hands each pick here, so a node becomes the Studio's selection and anything else lets it go.
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import { wired } from '../../core/node-edits.ts';
import { selection, type Selection } from '../store';
import { scoped } from '../scope';
import { layerName } from './labels';
import { nodeIcon, nodeLabel } from './node-look';
import { tsxOpen } from './tsx-open';
import { layerAt, type TsxPick } from './tsx-pick';
import type { IconName } from '../ui/icons';
import type { Label } from '../ui/labels';

/** The node picked with the selection it was picked as: it holds while that selection does, so any other pick (on
 * the frame, the timeline, Esc) lets it go with no more work. */
const made = scoped<{ sel: Selection; node: string } | null>(null);
/** The node of a layer's graph that is picked now, its id in the layer; none while anything else is. */
export const pickedNode = (): string | undefined => {
  const m = made();
  return m && selection() === m.sel ? m.node : undefined;
};

/** Follows a pick made in the composition in TSX (tsx-picked.ts pickTsx, where every press that picks there goes): a
 * node becomes the selection, its layer with the node; anything else lets a node pick go. */
export function followTsxPick(p: TsxPick) {
  if (p.kind !== 'node') {
    if (untracked(pickedNode)) selection.set(null);
    return;
  }
  if (untracked(pickedNode) === p.node && untracked(selection)?.layer === p.layer) return;
  // no time of its own: a graph is not on the clock, so a 批注 or 引用 on the node is at the playhead wherever it is
  // then (feedback.ts span), until I/O or the words' ends give it a stretch (setSpan, which keeps the node)
  const sel: Selection = {
    scope: 'layer',
    scene: '',
    layer: p.layer,
    picks: [{ scene: '', layer: p.layer }],
    label: tr('pick.node', { layer: layerName(p.layer), node: p.node }),
  };
  selection.set(sel);
  made.set({ sel, node: p.node });
}

/** The selection a node was picked as, given a stretch (feedback.ts setSpan): the node stays picked with it. */
export function carryNodePick(was: Selection | null, next: Selection) {
  const m = untracked(made);
  if (m && m.sel === was) made.set({ sel: next, node: m.node });
}

/** A node of the file open in front, as its box in the graph is drawn: its kind's icon and the colour of what it gives
 * out (a box when it is not there). */
export function nodeLook(layer: string, node: string): { icon: IconName; look?: Label } {
  const of = layerAt(tsxOpen()?.tree, layer);
  const n = of && wired(of).children.find((c) => c.id === node);
  if (!n) return { icon: 'box' as IconName };
  const look = nodeLabel(n);
  return { icon: nodeIcon(n) as IconName, ...(look ? { look } : {}) };
}
