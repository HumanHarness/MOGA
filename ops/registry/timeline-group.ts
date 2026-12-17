// Group layers (docs/decisions/timeline.md#group-layer): grouping layers of a layer composition into one timeline row,
// taking the group away, and its name and label. Part of the operation registry (DP6); inputs in
// core/timeline-edit-rpc.ts. The group draws nothing: no frame changes, only element order (grouping) and the rows.
import { mutateComposition } from './editing.ts';
import { rpcOperation, type Operation } from '../operation.ts';
import type { Context } from '../context.ts';
import { isTrackComposition } from '../../core/tracks.ts';
import { membersOf, newGroupId } from '../../core/group-layers.ts';
import { MG } from '../project.ts';
import { checkBase } from './timeline-edit.ts';
import type { Doc, Layer } from '../../core/types.ts';
import { coded } from '../../core/error-code.ts';

/** The composition, refused unless it is a layer composition. */
function layerDoc(ctx: Context, composition: string, op: string): Doc {
  const raw = ctx.project.get('compositions', composition) as Doc;
  if (isTrackComposition(raw)) throw new Error(`${op} is for layer compositions: a track composition's rows are its tracks`);
  return raw;
}

/** The group by id, or a refusal that lists them. */
function groupOf(d: Doc, id: string) {
  const g = (d.layer_groups ?? []).find((x) => x.id === id);
  if (!g) throw new Error(`no group layer "${id}" (groups: ${(d.layer_groups ?? []).map((x) => x.id).join(', ') || 'none'})`);
  return g;
}

/** Refuses a locked layer among `els`, saying what it would do to it. */
function unlocked(els: Layer[], doing: string) {
  const l = els.find((el) => el.locked);
  if (l) throw coded('element/locked', { id: l.id }, `"${l.id}" is locked: unlock it first (set_layers locked false) to ${doing}`);
}

/** What a group's change reads: the groups, and each layer's place and group. */
const groupsOf = (d: Doc) => [d.layer_groups ?? [], (d.elements ?? []).map((el) => [el.id, el.layer_group ?? null])];

export const TIMELINE_GROUP_OPERATIONS: Operation[] = [
  rpcOperation('group_elements', {
    fr: 'FR1',
    description:
      "Group layers of a layer composition into one group layer, as ⌘G does on the timeline: a row that holds them, so they are dragged together and folded away. They become side by side in element order, where the topmost was, keeping their order; each stays a layer of the composition, drawn, keyed and trimmed on its own, and nothing on the frame changes. A layer already in a group leaves it. Refused on a locked layer, an element inside a nested composition, or a track composition. base: the version it was worked out on. Answers the group's id and its layers, bottom first.",
    mutates: true,
    run(ctx, i) {
      const raw = layerDoc(ctx, i.composition, 'group_elements');
      const top = raw.elements ?? [];
      const names = MG.elementNames(raw);
      const ids = [...new Set((i.elements as string[]).map((r) => names.get(r) ?? r))];
      for (const id of ids)
        if (!top.some((el) => el.id === id))
          throw new Error(
            MG.elementIds(raw).includes(id) ? `"${id}" is inside a nested composition: group layers hold the composition's own layers` : `no element "${id}"`,
          );
      unlocked(
        top.filter((el) => ids.includes(el.id)),
        'group it',
      );
      const name = i.name?.replace(/\s+/g, ' ').trim();
      let group = '';
      let members: string[] = [];
      mutateComposition(ctx, i.composition, (d) => {
        checkBase(ctx.project, i.composition, i.base, groupsOf);
        const list = d.elements!;
        const picked = list.filter((el) => ids.includes(el.id));
        group = newGroupId(d, MG.elementIds(d));
        const n = (d.layer_groups ?? []).length + 1;
        (d.layer_groups ??= []).push({ id: group, name: name || `Group ${n}` });
        // side by side where the topmost was: the others come up under it
        const rest = list.filter((el) => !ids.includes(el.id));
        const above = list.slice(list.indexOf(picked.at(-1)!) + 1).filter((el) => !ids.includes(el.id)).length;
        for (const el of picked) el.layer_group = group;
        d.elements = [...rest.slice(0, rest.length - above), ...picked, ...rest.slice(rest.length - above)];
        members = picked.map((el) => el.id);
      });
      return { group, elements: members };
    },
  }),
  rpcOperation('ungroup_elements', {
    fr: 'FR1',
    description:
      'Take a group layer away, as ⌘⇧G does on the timeline: its layers stay where they are, in the same order, each a layer of the composition as before. Refused when a layer of it is locked. base: the version it was worked out on. Answers its layers, bottom first.',
    mutates: true,
    run(ctx, i) {
      const raw = layerDoc(ctx, i.composition, 'ungroup_elements');
      groupOf(raw, i.group);
      unlocked(membersOf(raw).get(i.group) ?? [], 'ungroup it');
      let members: string[] = [];
      mutateComposition(ctx, i.composition, (d) => {
        checkBase(ctx.project, i.composition, i.base, groupsOf);
        const ms = membersOf(d).get(i.group) ?? [];
        for (const el of ms) delete el.layer_group;
        d.layer_groups = (d.layer_groups ?? []).filter((g) => g.id !== i.group);
        members = ms.map((el) => el.id);
      });
      return { elements: members };
    },
  }),
  rpcOperation('set_group', {
    fr: 'FR1',
    description:
      'Rename a group layer, or set its label colour (one of the eight labels; null: the default). It changes no frame. base: the version it was worked out on.',
    mutates: true,
    run(ctx, i) {
      if (i.name === undefined && i.label === undefined) throw new Error('give a name or label to set');
      const raw = layerDoc(ctx, i.composition, 'set_group');
      groupOf(raw, i.group);
      const name = i.name?.replace(/\s+/g, ' ').trim();
      if (name === '') throw new Error('a group layer keeps a name');
      mutateComposition(ctx, i.composition, (d) => {
        checkBase(ctx.project, i.composition, i.base, (doc) => (doc.layer_groups ?? []).find((g) => g.id === i.group) ?? null);
        const g = groupOf(d, i.group);
        if (name) g.name = name;
        if (i.label === null) delete g.label;
        else if (i.label !== undefined) g.label = i.label;
      });
      return { group: i.group };
    },
  }),
];
