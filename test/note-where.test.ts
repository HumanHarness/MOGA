// Where a note points is worked out once (ops/where.ts) and given the same to every reader: list_notes, inbox and trail
// (MCP and the CLI), as the Studio's agent gets it in its prompt. A note keeps the region drawn for it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { jsonProject } from './helpers.ts';

const ctx = createContext(jsonProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

test('list_notes, inbox and trail give a note the same where', async () => {
  const region = { x: 760, y: 620, w: 400, h: 160 };
  const n = await run('add_note', { composition: 'teaser', t: 6.2, to: 7, element: 'cta', region, text: '按钮太晃' });
  assert.deepEqual(n.region, region);
  const listed = (await run('list_notes', { composition: 'teaser' })).find((x: any) => x.id === n.id);
  const where = listed.where;
  assert.equal(where.composition, 'teaser');
  assert.equal(where.t, 6.2);
  assert.equal(where.frame, 186);
  assert.equal(where.to, 7);
  assert.equal(where.toFrame, 210);
  assert.deepEqual(where.in, { composition: 'action', t: 0.867 });
  assert.equal(where.elementT, 0.867);
  assert.equal(where.about, 'elements');
  assert.deepEqual(where.region, region);
  assert.ok(where.version, 'the version it was said on');
  const [cta] = where.elements;
  assert.equal(cta.id, 'cta');
  assert.equal(cta.type, 'component');
  assert.match(cta.pointer, /^\/elements\/\d+\/elements\/\d+$/);
  assert.deepEqual(cta.nesting, ['action']);
  assert.equal(cta.start, 5.333);
  // the same where from the inbox (the past inbox, read or not) and from the trail
  const boxed = (await run('inbox', { composition: 'teaser', all: true, peek: true })).notes.find((x: any) => x.id === n.id);
  assert.deepEqual(boxed.where, where);
  const trailed = (await run('trail', { composition: 'teaser' })).notes.find((x: any) => x.id === n.id);
  assert.deepEqual(trailed.where, where);
});

test('a note on nothing picked points at what is on screen then', async () => {
  const n = await run('add_note', { composition: 'teaser', t: 5.333, to: 8, text: '这一段太暗' });
  const { where } = (await run('list_notes', { composition: 'teaser' })).find((x: any) => x.id === n.id);
  assert.equal(where.about, 'frame');
  assert.deepEqual(where.in, { composition: 'action', t: 0 });
  assert.deepEqual(
    where.elements.map((e: any) => e.id),
    ['ask', 'cta'],
  );
  assert.equal(where.elementT, undefined);
});

test('a stretch gives each element the part of it the element is in, on the film clock and its own', async () => {
  const n = await run('add_note', { composition: 'teaser', t: 4, to: 6, element: 'cta', text: '进场太慢' });
  const { where } = (await run('list_notes', { composition: 'teaser' })).find((x: any) => x.id === n.id);
  const [cta] = where.elements;
  assert.equal(cta.start, 5.333);
  assert.ok(cta.end > 6);
  assert.deepEqual(cta.inRange, { start: 5.333, end: 6 });
  assert.deepEqual(cta.own, { start: 0, end: 0.667 });
  // a moment: on the element's own clock alone
  const m = await run('add_note', { composition: 'teaser', t: 6.2, element: 'cta', text: '按钮' });
  const moment = (await run('list_notes', { composition: 'teaser' })).find((x: any) => x.id === m.id).where.elements[0];
  assert.equal(moment.inRange, undefined);
  assert.deepEqual(moment.own, { start: 0.867 });
  // picked but not on screen in the stretch: neither
  const off = await run('add_note', { composition: 'teaser', t: 0, to: 1, element: 'cta', text: '太早' });
  const gone = (await run('list_notes', { composition: 'teaser' })).find((x: any) => x.id === off.id).where.elements[0];
  assert.equal(gone.inRange, undefined);
  assert.equal(gone.own, undefined);
});

test('in a composition written in TSX, a note points at its elements by file, lines and time', async () => {
  const tsx = createContext(jsonProject());
  await registry.run('convert_project', {}, tsx);
  const go = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, tsx);
  const n = await go('add_note', { composition: 'teaser', t: 1, to: 2, element: 'intro/intro-look/intro-frame/intro-world/sub', text: '副标题太淡' });
  const where = (await go('list_notes', { composition: 'teaser' })).find((x: any) => x.id === n.id).where;
  assert.equal(where.frame, 30);
  assert.equal(where.toFrame, 60);
  assert.equal(where.about, 'elements');
  assert.deepEqual(where.elements, [
    {
      id: 'sub',
      type: 'Text',
      // the scene it is in was made a component when the project was converted
      pointer: 'compositions/teaser/intro-frame.tsx#L29-39',
      nesting: [],
      start: 0,
      end: 3.167,
      inRange: { start: 1, end: 2 },
      own: { start: 1, end: 2 },
    },
  ]);
  // on nothing picked: what is on screen then, never a layer's wiring (its Draw and Output)
  const all = await go('add_note', { composition: 'teaser', t: 6, text: '这一刻太空' });
  const here = (await go('list_notes', { composition: 'teaser' })).find((x: any) => x.id === all.id).where;
  assert.equal(here.about, 'frame');
  const ids = here.elements.map((e: any) => e.id);
  assert.deepEqual(ids.slice(0, 3), ['action', 'action-look', 'action-frame'], 'the scene on then, and none of the others');
  assert.ok(ids.includes('cta') && ids.includes('ask'), ids.join());
  assert.ok(!ids.some((id: string) => /-(draw|out)$/.test(id)), ids.join());
});
