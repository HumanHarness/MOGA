// Group layers (docs/decisions/timeline.md#group-layer): grouping layers of a layer composition into one timeline row,
// taking the group away, and its name and label. Part of the operation registry (DP6); inputs in
// core/timeline-edit-rpc.ts. The group draws nothing: no frame changes, only element order (grouping) and the rows.
import { rpcOperation, type Operation } from '../operation.ts';
import { editTsx } from './tsx-run.ts';
import { tsxGroupElements, tsxSetGroup, tsxUngroupElements } from './tsx-arrange.ts';

export const TIMELINE_GROUP_OPERATIONS: Operation[] = [
  rpcOperation('group_elements', {
    fr: 'FR1',
    description:
      "Group layers of a layer composition into one group layer, as ⌘G does on the timeline: a row that holds them, so they are dragged together and folded away. They become side by side in element order, where the topmost was, keeping their order; each stays a layer of the composition, drawn, keyed and trimmed on its own, and nothing on the frame changes. A layer already in a group leaves it. Refused on a locked layer, an element inside a nested composition, or a track composition. base: the version it was worked out on. Answers the group's id and its layers, bottom first.",
    mutates: true,
    run: editTsx(tsxGroupElements),
  }),
  rpcOperation('ungroup_elements', {
    fr: 'FR1',
    description:
      'Take a group layer away, as ⌘⇧G does on the timeline: its layers stay where they are, in the same order, each a layer of the composition as before. Refused when a layer of it is locked. base: the version it was worked out on. Answers its layers, bottom first.',
    mutates: true,
    run: editTsx(tsxUngroupElements),
  }),
  rpcOperation('set_group', {
    fr: 'FR1',
    description:
      'Rename a group layer, or set its label colour (one of the eight labels; null: the default). It changes no frame. base: the version it was worked out on.',
    mutates: true,
    run: editTsx(tsxSetGroup),
  }),
];
