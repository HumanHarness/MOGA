// A JSON document's bytes end the same on every copy (docs/decisions/sync.md): a copy that wrote an object's keys in
// another order (library/media.json, sorted by its writer, ops/media-ids.ts save) gets the room's order back, even
// when the values are the same and so no change is ever said about it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync } from '../ops/live-sync.ts';
import { forget } from '../ops/media-ids.ts';
import { memoryRoom, project, settle } from './live-room.ts';

const M = 'library/media.json';
const entry = (p: string) => ({ path: `media/${p}`, bytes: 1, hash: p });
const bytes = (c: { dir: string }) => fs.readFileSync(path.join(c.dir, M), 'utf8');
async function idle(...cs: LiveSync[]) {
  for (let i = 0; i < 3; i++) {
    await settle();
    for (const c of cs) await c.idle();
  }
}

test('media.json: an id added offline while another is deleted ends byte for byte the same on both copies', async () => {
  const room = memoryRoom();
  const start = { 'a-0001': entry('a.png'), 'c-0003': entry('c.png'), 'd-0004': entry('d.png') };
  const one = new LiveSync(project({ 'moga.json': { name: 'P' }, [M]: start }), 'room-order', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  one.start();
  await idle(one);
  const two = new LiveSync(project({ 'moga.json': { name: 'empty' } }), 'room-order', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  two.start();
  await idle(one, two);
  assert.equal(bytes(two), bytes(one));

  // B away: it takes in a file, its table written sorted as ops/media-ids.ts save writes it
  two.stop();
  const t = JSON.parse(bytes(two)) as Record<string, unknown>;
  t['b-0002'] = entry('b.png');
  fs.writeFileSync(path.join(two.dir, M), JSON.stringify(Object.fromEntries(Object.entries(t).sort(([x], [y]) => x.localeCompare(y))), null, 2) + '\n');
  // meanwhile A forgets another
  forget(one.dir, 'd-0004');
  one.noteWrite(path.join(one.dir, M));
  await idle(one);
  two.start();
  await idle(one, two);

  assert.deepEqual(JSON.parse(bytes(two)), JSON.parse(bytes(one)), 'same content');
  assert.equal(bytes(two), bytes(one), 'same bytes');
  one.stop();
  two.stop();
});

test('media.json: an id taken in on a live copy, sorted before ones already there, ends byte for byte the same', async () => {
  const room = memoryRoom();
  const start = { 'a-0001': entry('a.png'), 'c-0003': entry('c.png') };
  const one = new LiveSync(project({ 'moga.json': { name: 'P' }, [M]: start }), 'room-order2', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  one.start();
  await idle(one);
  const two = new LiveSync(project({ 'moga.json': { name: 'empty' } }), 'room-order2', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  two.start();
  await idle(one, two);
  const t = JSON.parse(bytes(two)) as Record<string, unknown>;
  t['b-0002'] = entry('b.png');
  fs.writeFileSync(path.join(two.dir, M), JSON.stringify(Object.fromEntries(Object.entries(t).sort(([x], [y]) => x.localeCompare(y))), null, 2) + '\n');
  two.noteWrite(path.join(two.dir, M));
  await idle(one, two);
  assert.deepEqual(JSON.parse(bytes(two)), JSON.parse(bytes(one)), 'same content');
  assert.equal(bytes(two), bytes(one), 'same bytes');
  one.stop();
  two.stop();
});
