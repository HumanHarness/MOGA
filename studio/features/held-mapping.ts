import { scoped, scopedComputed } from '../scope';
import { findElement } from '../../core/tsx-attr.ts';
import type { Mapping } from '../../core/mapping-input.ts';
import { tsxOpen } from './tsx-open';
import { pickedNode } from './node-pick';
import { selection } from '../store';
type Target = { element: string; attr: string };
type Draft = Target & { path: string; expected: string | null; map: Mapping; compare: boolean };
export const draft = scoped<Draft | null>(null);
export function original(t: Target) {
  const file = tsxOpen(),
    found = file && findElement(file.tree, t.element);
  return found && 'el' in found ? (found.el.attrs[t.attr] ?? null) : undefined;
}
export const validDraft = scopedComputed(() => {
  const d = draft();
  return d && tsxOpen()?.path === d.path && original(d) === d.expected ? d : null;
});
/** One step of a layer's graph shown alone in the preview (只看这一步, ops/engine-preview.ts `lookOnly`): it holds while
 * that node stays picked in that file, so any other pick, Esc or another tab shows the whole picture again. */
export const lookStep = scoped<{ path: string; layer: string; node: string } | null>(null);
export const lookingAt = scopedComputed(() => {
  const l = lookStep();
  return l && tsxOpen()?.path === l.path && pickedNode() === l.node && selection()?.layer === l.layer ? l : null;
});
export function toggleLook() {
  const node = pickedNode(),
    layer = selection()?.layer,
    path = tsxOpen()?.path;
  lookStep.set(lookingAt() || !node || !layer || !path ? null : { path, layer, node });
}
// What the preview holds over the file as written: the expression itself, so scrubbing still samples the driver's
// keys, and the one step looked at.
export const previewMapping = scopedComputed(() => {
  const d = validDraft();
  const l = lookingAt();
  const held = d && !d.compare ? { [d.element]: { [d.attr]: { $mapping: d.map, expected: d.expected } } } : null;
  return l ? { ...held, $look: { layer: l.layer, node: l.node } } : held;
});
