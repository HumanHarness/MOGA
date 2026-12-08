// Where a note points is worked out once (ops/where.ts) and given the same to every reader: list_notes, inbox and trail
// (MCP and the CLI), as the Studio's agent gets it in its prompt. A note keeps the region drawn for it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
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
