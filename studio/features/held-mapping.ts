import { scoped, scopedComputed, scopedLinked } from '../scope';
import { isOpen, open } from '../panels';
import { findElement } from '../../core/tsx-attr.ts';
import type { Mapping } from '../../core/mapping-input.ts';
import { editTsx, tsxOpen } from './tsx-open';
import { mapSource } from '../../core/tsx-mapping.ts';
import { pickedNode } from './node-pick';
import { selection } from '../store';
import { layerAt, pickedLayer } from './tsx-pick';
import { tsxPick } from './tsx-picked';
type Target = { element: string; attr: string };
type Draft = Target & { path: string; expected: string | null; map: Mapping; compare: boolean };
export const mappingDraft = scoped<Draft | null>(null);
export const saveMapping = ({ element, attr, expected, map }: Draft) => editTsx({ set: { guard: 'mapping', element, attr, expected, value: mapSource(map) } });
export function original(t: Target) {
  const file = tsxOpen(),
    found = file && findElement(file.tree, t.element);
  return found && 'el' in found ? (found.el.attrs[t.attr] ?? null) : undefined;
}
export const validDraft = scopedComputed(() => {
  const d = mappingDraft();
  return d && tsxOpen()?.path === d.path && original(d) === d.expected ? d : null;
});
/** Where a look is made: the graph showing, the layer it shows (the last one, so letting the pick go with Esc keeps
 * it) and the file in front. */
const graphLayer = scopedComputed<string | null>((p) => pickedLayer(tsxPick()) ?? p ?? null);
const lookPlace = scopedComputed(() => `${isOpen('graph')}\u0000${graphLayer() ?? ''}\u0000${tsxOpen()?.path ?? ''}`);
/** One step of a layer's graph shown alone in the preview (只看这一步, ops/engine-preview.ts `lookOnly`): it holds
 * while the graph shows that layer, whatever node of it is picked meanwhile, and lets go by itself once the graph
 * turns to another layer, is hidden or closed, or another file comes in front, since the graph is where the look is
 * named and a look kept out of sight leaves the preview showing one layer with no reason on screen. The chips in the
 * graph and on the preview (graph-look.tsx) and the button again let it go too. */
export const lookStep = scopedLinked<{ path: string; layer: string; node: string } | null>(() => (lookPlace(), null));
export const lookingAt = scopedComputed(() => {
  const l = lookStep();
  const file = tsxOpen();
  return l && file?.path === l.path && layerAt(file.tree, l.layer)?.children.some((c) => c.id === l.node) ? l : null;
});
/** The node picked looked at alone, or, when it is the one looked at, the whole picture again. */
export function toggleLook() {
  const node = pickedNode(),
    layer = selection()?.layer,
    path = tsxOpen()?.path;
  const on = lookingAt();
  // the graph names the look: show it first, then read the look so the change of place is taken before the step
  open('graph');
  lookStep();
  lookStep.set(!node || !layer || !path || (on?.node === node && on.layer === layer) ? null : { path, layer, node });
}
export const endLook = () => lookStep.set(null);
// What the preview holds over the file as written: the expression itself, so scrubbing still samples the driver's
// keys, and the one step looked at.
export const previewMapping = scopedComputed(() => {
  const d = validDraft();
  const l = lookingAt();
  const held = d && !d.compare ? { [d.element]: { [d.attr]: { $mapping: d.map, expected: d.expected } } } : null;
  return l ? { ...held, $look: { layer: l.layer, node: l.node } } : held;
});
