// Groups on the timeline panel (docs/decisions/timeline.md#group-layer): ⌘G puts the picked layers in one group
// (group_elements), ⌘⇧G takes the picked layers' group away (ungroup_elements). A group is a row of the composition's
// tree like any other, its layers under it while it is open (timeline-tree.ts).
import { untracked } from 'nsh';
import { t as tr } from 'nsh/i18n';
import type { TimelineRows } from '../../core/timeline-edit-rpc.ts';
import { rpc } from '../api';
import { here } from '../scope';
import { refresh, selection, tell, timelineComposition } from '../store';
import { deletable } from './delete-elements';
import { opened, rows, type RowEdit } from './timeline-rows';
import { treeRows, type TreeRow } from './timeline-tree';
import { errorWords } from './error-words';

/** The panel's rows, top first: the composition's tree, an element's children shown while it is open. */
export const arrange = (r: TimelineRows | null): TreeRow[] => treeRows(r?.rows ?? [], (id) => !!opened()[id]);

const writeAt = (...[op, input, w = here()]: RowEdit<'group_elements' | 'ungroup_elements'>) => {
  const v = untracked(rows)?.version;
  return rpc(op, { composition: untracked(timelineComposition), ...input, ...(v ? { base: v } : {}) }, w).then(
    () => w.run(refresh),
    (e: unknown) => w.run(() => tell(errorWords(e))),
  );
};

/** ⌘G: the picked layers in one group layer. False when fewer than one layer of a layer composition is picked. */
export function groupPicked(w = here()): boolean {
  const ids = deletable(untracked(selection));
  if (untracked(rows)?.layout !== 'layers' || !ids.length) return false;
  const n = (untracked(rows)?.rows ?? []).filter((r) => r.tsx?.tag === 'Group').length + 1;
  void writeAt('group_elements', { elements: ids, name: tr('timeline.group_named', { n }) }, w);
  return true;
}

/** ⌘⇧G: the group layers of the picked layers taken away, their layers left where they are. */
export function ungroupPicked(w = here()): boolean {
  const ids = new Set(deletable(untracked(selection)));
  const gs = new Set((untracked(rows)?.rows ?? []).filter((r) => ids.has(r.id) && r.layer?.group).map((r) => r.layer!.group!));
  for (const group of gs) void writeAt('ungroup_elements', { group }, w);
  return gs.size > 0;
}
