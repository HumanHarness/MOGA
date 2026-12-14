// What compare mode's step did to each element of the composition it shows: changed, added or removed, read off the
// History diff the tab already loaded (review.tsx changes), never a diff of its own. The element list colours its rows
// by it and compare mode's outlines draw in the same colour: changed amber, added green, removed red.
import type { Unit } from '../api';
import { active, activeTab, tabs } from '../store';
import { scopedComputed } from '../scope';
import type { Label } from '../ui/labels';
import { changes } from './review';

/** The tab in front back to itself, out of compare mode. */
export function endDiff() {
  const i = active();
  tabs.set(tabs().map((t, k) => (k === i ? { ...t, compare: undefined } : t)));
}
/** The tab in front is in compare mode: a change on its composition, or its own element or composition against a version. */
export const comparing = () => !!activeTab()?.compare;
// these read straight off the tab, not kept in computeds of their own: one made from activeTab could keep the tab it
// saw while compare mode was opening, and show no change (nor its stages) once it was in front
export const target = () => activeTab()?.compare ?? null;
export const units = () => {
  const t = target();
  return t && !t.grid ? (changes()[`${t.from}..${t.to}`]?.units ?? []) : [];
};
/** The step's elements on what the tab shows (its composition, or its asset). */
export const stepUnits = () => {
  const t = target();
  return units().filter((u) => (t?.composition ? u.composition === t.composition : !t?.asset || u.asset === t.asset));
};

export type DiffStatus = Unit['status'];
/** Each status in a label colour of the theme, as the outlines and the rows draw it. */
export const DIFF_LOOK: Record<DiffStatus, Label> = { changed: 'amber', added: 'green', removed: 'red' };

/** The element a unit is about, by the id the element list and the stage know it by: a layer, or a nested composition. */
const elementOf = (u: Unit) => (u.kind === 'layer' ? u.layer : undefined);
/** The step's unit for each element of the composition shown, by id; empty outside compare mode. */
export const diffUnits = scopedComputed(() => {
  const out = new Map<string, Unit>();
  if (!comparing()) return out;
  for (const u of stepUnits()) {
    const id = elementOf(u);
    if (id) out.set(id, u);
  }
  return out;
});
/** The step's units inside each composition nested in the one shown, by its id: its row counts as changed. */
export const insideUnits = scopedComputed(() => {
  const out = new Map<string, Unit[]>();
  if (!comparing()) return out;
  for (const u of stepUnits()) if (u.scene && u.layer !== u.scene) out.set(u.scene, [...(out.get(u.scene) ?? []), u]);
  return out;
});
/** What the step did to each element of the composition shown, by id. */
export const diffStatus = scopedComputed(() => new Map([...diffUnits()].map(([id, u]) => [id, u.status] as const)));
/** The step's removed elements, in the order the diff lists them: the after side lacks them, so the list adds them. */
export const removedElements = scopedComputed(() => [...diffStatus()].flatMap(([id, s]) => (s === 'removed' ? [id] : [])));
