import { scoped, scopedComputed } from '../scope';
import { findElement } from '../../core/tsx-attr.ts';
import type { Mapping } from '../../core/mapping-input.ts';
import { tsxOpen } from './tsx-open';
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
// Preview the expression itself, so scrubbing still samples the driver's keys.
export const previewMapping = scopedComputed(() => {
  const d = validDraft();
  return d && !d.compare ? { [d.element]: { [d.attr]: { $mapping: d.map, expected: d.expected } } } : null;
});
