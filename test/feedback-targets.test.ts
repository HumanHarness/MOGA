// Feedback is about targets named by path from its composition, and sits in time by the one it was said about, or on
// the composition's own clock (docs/decisions/feedback.md#time-and-targets). Records from before read the same way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { Library } from '../ops/library.ts';
import { feedbackShape, idOfPath, ownClockStart, pathOf, targetPath } from '../core/feedback-targets.ts';
import fs from 'node:fs';
import path from 'node:path';
import { jsonProject } from './helpers.ts';

test('a record from before: its element, the elements picked and a region become targets; time follows the first', () => {
  const s = feedbackShape(
    { composition: 'launch', layer: 'hero', layers: ['hero', 'card'], region: { x: 1, y: 2, w: 3, h: 4 }, t: 2, to: 3, anchor: { offset: 1.5 } },
    { clockStart: (id) => (id === 'hero' ? 0.25 : undefined) },
  );
  assert.deepEqual(s.targets, [{ element: 'launch/hero' }, { element: 'launch/card' }, { region: { x: 1, y: 2, w: 3, h: 4 } }]);
  assert.deepEqual(s.time, { from: 0, offset: 1.75, length: 1 });
});

test('without a look, the anchor from the element’s start stands in for its own clock', () => {
  assert.deepEqual(feedbackShape({ composition: 'launch', layer: 'hero', t: 2, anchor: { offset: 1.5 } }).time, { from: 0, offset: 1.5 });
});

test('a track becomes every element on it', () => {
  const s = feedbackShape({ composition: 'film', track: 'logo', t: 1 }, { track: () => ['logo', 'logo-2'] });
  assert.deepEqual(s.targets, [{ element: 'film/logo' }, { element: 'film/logo-2' }]);
});

test('feedback about no element is a fixed moment or stretch on the composition’s clock', () => {
  assert.deepEqual(feedbackShape({ composition: 'launch', t: 3.4, to: 4.6, anchor: { offset: 0.4, in: 'intro' } }), {
    targets: [],
    time: { clock: { t: 3.4, to: 4.6 } },
  });
  assert.deepEqual(feedbackShape({ composition: 'launch', t: 1, region: { x: 0, y: 0, w: 9, h: 9 } }).time, { clock: { t: 1 } });
});

test('stored targets and time are read as they are', () => {
  const targets = [{ keys: 'launch/hero', value: 'x', at: [1, 1.6] }, { node: 'launch/badge/ring' }];
  assert.deepEqual(feedbackShape({ composition: 'launch', layer: 'other', targets, time: { from: 0 } }), { targets, time: { from: 0 } });
});

test('paths and clocks', () => {
  assert.equal(pathOf('launch', 'hero'), 'launch/hero');
  assert.equal(idOfPath('launch/badge/ring'), 'ring');
  assert.equal(targetPath({ keys: 'launch/hero', value: 'x' }), 'launch/hero');
  assert.equal(targetPath({ region: { x: 0, y: 0, w: 1, h: 1 } }), undefined);
  assert.equal(ownClockStart(4, { in: 2, rate: 2 }), 3);
  assert.equal(ownClockStart(4, undefined), 4);
});

const dir = jsonProject();
const ctx = createContext(dir);
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('add_note keeps targets and a time on the element’s own clock, and lists them', async () => {
  const n = await run('add_note', { composition: 'teaser', t: 9.2, to: 9.7, element: 'logo', region: { x: 10, y: 20, w: 30, h: 40 }, text: 'logo 太小' });
  assert.deepEqual(n.targets, [{ element: 'teaser/logo', kind: 'text' }, { region: { x: 10, y: 20, w: 30, h: 40 } }]);
  assert.equal(n.time.from, 0);
  assert.equal(n.time.length, 0.5);
  const logo = (await run('get_composition', { name: 'teaser' })).elements;
  assert.ok(logo, 'the composition is there');
  assert.ok(n.time.offset >= 0 && n.time.offset <= 9.2, `offset ${n.time.offset} is on the logo's own clock`);
  const stored = new Library(ctx.project).example(n.id);
  assert.deepEqual(stored.targets, n.targets, 'kept in the record');
  const listed = (await run('list_notes', { composition: 'teaser' })).find((x: any) => x.id === n.id);
  assert.deepEqual(listed.targets, n.targets);
});

test('add_note about no element is fixed on the composition’s clock', async () => {
  const n = await run('add_note', { composition: 'teaser', t: 3.4, to: 4.6, text: '这一段偏慢' });
  assert.deepEqual(n.targets, []);
  assert.deepEqual(n.time, { clock: { t: 3.4, to: 4.6 } });
});

test('a record saved before targets existed is listed with them', async () => {
  const lib = new Library(ctx.project);
  lib.save({
    id: 'nold01',
    scope: 'frame',
    composition: 'teaser',
    layer: 'logo',
    t: 9.2,
    note: '旧的',
    author: 'human',
    createdAt: new Date().toISOString(),
    status: 'open',
  });
  const listed = (await run('list_notes', { composition: 'teaser' })).find((x: any) => x.id === 'nold01');
  assert.deepEqual(listed.targets, [{ element: 'teaser/logo', kind: 'text' }]);
  assert.equal(listed.time.from, 0);
  assert.equal(lib.example('nold01').targets, undefined, 'reading writes nothing');
});

test('add_note about a node of a layer keeps it after the layer, follows the layer, and says when the node is gone', async () => {
  const d = jsonProject();
  fs.copyFileSync(path.join(import.meta.dirname, '../engine/fixture/source/layers.tsx'), path.join(d, 'compositions/layers.tsx'));
  const c = createContext(d);
  const at = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, c);
  const n = await at('add_note', { composition: 'layers', t: 1, element: 'title', node: 'title-glow', text: '光太散' });
  assert.deepEqual(
    n.targets.map((g: Record<string, unknown>) => ('node' in g ? g : { element: g.element })),
    [{ element: 'layers/title' }, { node: 'layers/title/title-glow' }],
  );
  assert.equal(n.time.from, 0, 'its time follows the layer');
  const listed = async () => (await at('list_notes', { composition: 'layers' })).find((x: any) => x.id === n.id);
  assert.deepEqual(
    (await listed()).placed.targets.map((g: any) => !!g.gone),
    [false, false],
    'the layer and its node are there',
  );
  await at('write_tsx_nodes', { path: 'compositions/layers.tsx', layer: 'title', edit: { edit: 'delete', nodes: ['title-glow'] } });
  assert.deepEqual(
    (await listed()).placed.targets.map((g: any) => !!g.gone),
    [false, true],
    'the node deleted is gone, its layer is not',
  );
  await assert.rejects(at('add_note', { composition: 'layers', t: 1, node: 'title-glow', text: 'x' }), /give element/);
});
