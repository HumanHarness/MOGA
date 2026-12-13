// Group layers (docs/decisions/timeline.md#group-layer): group_elements makes the layers side by side where the topmost
// was, ungroup_elements leaves every layer where it is, set_group names and colours it; I9 (members side by side) holds
// after moving a layer in or out of a group and after pasting a copy elsewhere; the timeline rows name each layer's group.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { scattered, tidyGroups } from '../core/group-layers.ts';
import type { Doc } from '../core/types.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const doc = () => ctx.project.get('compositions', 'gr') as Doc;
const order = () => doc().elements!.map((e) => e.id + (e.layer_group ? `:${e.layer_group}` : ''));
const shape = (id: string, start = 0) => ({ id, type: 'shape', start, end: start + 2, props: { x: 0, y: 0, w: 10, h: 10 } });

test('group_elements puts the layers side by side where the topmost was; ungroup leaves them; set_group names it', async () => {
  await run('put_composition', {
    name: 'gr',
    composition: { version: 2, meta: { width: 100, height: 100, fps: 10, duration: 5 }, elements: ['a', 'b', 'c', 'd', 'e'].map((id) => shape(id)) },
  });
  const out = await run('group_elements', { composition: 'gr', elements: ['b', 'd'], name: '标题' });
  assert.deepEqual(out, { group: 'g1', elements: ['b', 'd'] });
  // b came up under d, which stayed below e: a, c, b, d, e
  assert.deepEqual(order(), ['a', 'c', 'b:g1', 'd:g1', 'e']);
  assert.deepEqual(doc().layer_groups, [{ id: 'g1', name: '标题' }]);
  const rows = await run('timeline_rows', { composition: 'gr' });
  assert.deepEqual(rows.groups, [{ id: 'g1', name: '标题' }]);
  assert.deepEqual(
    rows.rows.map((r: any) => [r.id, r.layer.group ?? null]),
    [
      ['e', null],
      ['d', 'g1'],
      ['b', 'g1'],
      ['c', null],
      ['a', null],
    ],
  );
  await run('set_group', { composition: 'gr', group: 'g1', name: 'Titles', label: 'amber' });
  assert.deepEqual(doc().layer_groups, [{ id: 'g1', name: 'Titles', label: 'amber' }]);
  await assert.rejects(run('set_group', { composition: 'gr', group: 'nope', name: 'x' }), /no group layer "nope"/);
  // grouping a member again takes it from its old group, which goes when it has none left
  await run('group_elements', { composition: 'gr', elements: ['a', 'b', 'd'] });
  assert.deepEqual(order(), ['c', 'a:g2', 'b:g2', 'd:g2', 'e']);
  assert.deepEqual(
    doc().layer_groups!.map((g) => g.id),
    ['g2'],
  );
  await run('ungroup_elements', { composition: 'gr', group: 'g2' });
  assert.deepEqual(order(), ['c', 'a', 'b', 'd', 'e']);
  assert.equal(doc().layer_groups, undefined);
  await run('undo', {});
  assert.deepEqual(order(), ['c', 'a:g2', 'b:g2', 'd:g2', 'e']);
});

test('a layer moved into a group row joins it; moved out, leaves it; a copy pasted away from its group is not in it', async () => {
  await run('put_composition', {
    name: 'gr',
    composition: { version: 2, meta: { width: 100, height: 100, fps: 10, duration: 5 }, elements: ['a', 'b', 'c', 'd'].map((id) => shape(id)) },
  });
  await run('group_elements', { composition: 'gr', elements: ['b', 'c'] });
  assert.deepEqual(order(), ['a', 'b:g1', 'c:g1', 'd']);
  // a up into b's row: it joins the group
  await run('move_elements', { composition: 'gr', elements: ['a'], by: 0, row: 'b' });
  assert.deepEqual(order(), ['b:g1', 'a:g1', 'c:g1', 'd']);
  // c up into d's row: it leaves
  await run('move_elements', { composition: 'gr', elements: ['c'], by: 0, row: 'd' });
  assert.deepEqual(order(), ['b:g1', 'a:g1', 'd', 'c']);
  // the members, all by the same time, as the group's bar is dragged
  await run('move_elements', { composition: 'gr', elements: ['b', 'a'], by: 5 });
  assert.deepEqual(
    doc().elements!.map((e) => e.start),
    [0.5, 0.5, 0, 0],
  );
  // a copy of b pasted on top is not beside its group: it is a layer of its own
  await run('paste_elements', { composition: 'gr', from: 'gr', elements: ['b'], at: 3 });
  const list = doc().elements!;
  assert.equal(list.at(-1)!.layer_group, undefined);
  assert.equal(scattered(doc()), null);
  await assert.rejects(run('group_elements', { composition: 'gr', elements: ['nope'] }), /no element "nope"/);
  await run('set_layers', { composition: 'gr', elements: ['d'], locked: true });
  await assert.rejects(run('group_elements', { composition: 'gr', elements: ['d', 'c'] }), /"d" is locked/);
});

test('tidyGroups keeps the longest run of a group, drops empty groups and members naming none, and all in a track composition', () => {
  const d: Doc = {
    layer_groups: [
      { id: 'g1', name: 'one' },
      { id: 'g2', name: 'two' },
    ],
    elements: [{ id: 'a', layer_group: 'g1' }, { id: 'b' }, { id: 'c', layer_group: 'g1' }, { id: 'd', layer_group: 'g1' }, { id: 'e', layer_group: 'gone' }],
  };
  assert.equal(scattered(d), 'g1');
  tidyGroups(d);
  assert.deepEqual(
    d.elements!.map((e) => e.layer_group ?? null),
    [null, null, 'g1', 'g1', null],
  );
  assert.deepEqual(d.layer_groups, [{ id: 'g1', name: 'one' }]);
  const t: Doc = { timeline: 'tracks', layer_groups: [{ id: 'g1', name: 'one' }], elements: [{ id: 'a', layer_group: 'g1' }] };
  tidyGroups(t);
  assert.deepEqual([t.layer_groups, t.elements![0]!.layer_group], [undefined, undefined]);
});
