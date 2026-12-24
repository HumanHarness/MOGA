// An id-keyed JSON table's bytes end the same on every copy (docs/decisions/sync.md#key-order): every writer and the
// room's own writes put its keys in code-unit order (core/json-tables.ts), so a copy that added a key and one that
// heard it write the same bytes, although no change is ever said about the order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync } from '../ops/live-sync.ts';
import { forget, identifyMedia } from '../ops/media-ids.ts';
import { Project } from '../ops/project.ts';
import { formatFile } from '../core/sync-patch.ts';
import { inKeyOrder, jsonText } from '../core/json-tables.ts';
import { memoryRoom, project, settle, virtualClock } from './live-room.ts';

virtualClock();

const M = 'library/media.json';
const L = 'locales/en.json';
const entry = (p: string) => ({ path: `media/${p}`, bytes: 1, hash: p });
const bytes = (c: { dir: string }, f = M) => fs.readFileSync(path.join(c.dir, f), 'utf8');
async function idle(...cs: LiveSync[]) {
  for (let i = 0; i < 3; i++) {
    await settle();
    for (const c of cs) await c.idle();
  }
}

test('media.json: an id added offline while another is deleted ends byte for byte the same on both copies', async () => {
  const room = memoryRoom();
  const start = { 'a-0001': entry('a.png'), 'c-0003': entry('c.png'), 'd-0004': entry('d.png') };
  const one = new LiveSync(project({ 'moga.json': { name: 'P' }, [M]: start }), 'room-order', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
  });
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
  const one = new LiveSync(project({ 'moga.json': { name: 'P' }, [M]: start }), 'room-order2', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
  });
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

// two copies, both on the room `name`, the second joining the first's project
async function pair(name: string, files: Record<string, unknown>) {
  const room = memoryRoom();
  const one = new LiveSync(project({ 'moga.json': { name: 'P' }, ...files }), name, { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  one.start();
  await idle(one);
  const two = new LiveSync(project({ 'moga.json': { name: 'empty' } }), name, { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  two.start();
  await idle(one, two);
  return [one, two] as const;
}

test('media.json: files taken in on two copies offline at once end byte for byte the same, keys in code-unit order', async () => {
  const [one, two] = await pair('room-order3', { [M]: { 'm-0001': entry('m.png') } });
  one.stop();
  two.stop();
  const take = (c: LiveSync, name: string) => {
    fs.mkdirSync(path.join(c.dir, 'media'), { recursive: true });
    fs.writeFileSync(path.join(c.dir, 'media', name), name);
    return identifyMedia(c.dir, `media/${name}`)!.id;
  };
  // ids (lower-cased by newId) whose order by localeCompare is not their order by code unit: é sorts before f by
  // localeCompare, after it by code unit
  const a = take(one, 'éclair.png');
  const b = take(two, 'fig.png');
  assert.ok(a.localeCompare(b) < 0 && b < a, 'the two orders differ');
  one.start();
  two.start();
  await idle(one, two);
  assert.deepEqual(Object.keys(JSON.parse(bytes(one))), ['m-0001', a, b].sort());
  assert.equal(bytes(two), bytes(one), 'same bytes');
  one.stop();
  two.stop();
});

test('locales: strings translated on two copies at once end byte for byte the same', async () => {
  const [one, two] = await pair('room-order4', { [L]: { 你好: 'Hello' } });
  two.stop();
  new Project(two.dir).putMessages('en', { ...new Project(two.dir).messages('en'), apple: 'Apfel' });
  new Project(one.dir).putMessages('en', { ...new Project(one.dir).messages('en'), Zebra: 'Zebra' });
  one.noteWrite(path.join(one.dir, L));
  await idle(one);
  two.start();
  await idle(one, two);
  assert.deepEqual(Object.keys(JSON.parse(bytes(one, L))), ['Zebra', 'apple', '你好']);
  assert.equal(bytes(two, L), bytes(one, L), 'same bytes');
  one.stop();
  two.stop();
});

test('json tables: the bytes depend only on the value, and nothing but the tables is reordered', () => {
  const v = { b: 1, B: 2, a: 3, é: 4, '-x': 5 };
  const w = { é: 4, a: 3, '-x': 5, B: 2, b: 1 };
  assert.equal(formatFile(M, v), formatFile(M, w));
  assert.equal(formatFile(M, v), jsonText(M, w));
  assert.deepEqual(Object.keys(JSON.parse(formatFile(M, v))), ['-x', 'B', 'a', 'b', 'é']);
  // reads: by reader, then by note
  const reads = { z: { n2: 't', n1: 't' }, a: { m: 't' } };
  assert.equal(jsonText('library/reads.json', reads), JSON.stringify({ a: { m: 't' }, z: { n1: 't', n2: 't' } }, null, 2) + '\n');
  // moga.json: only its package and bundle maps; folders.json: its maps, not its folder list
  const moga = { name: 'P', lang: 'en', packages: { z: 1, a: 2 }, bundles: { y: { items: { q: 1, p: 2 } } } };
  assert.deepEqual(
    JSON.stringify(inKeyOrder('moga.json', moga)),
    JSON.stringify({ name: 'P', lang: 'en', packages: { a: 2, z: 1 }, bundles: { y: { items: { p: 2, q: 1 } } } }),
  );
  const folders = { folders: ['z', 'a'], items: { 'c:z': 'z', 'c:a': 'a' } };
  assert.deepEqual(JSON.stringify(inKeyOrder('library/folders.json', folders)), JSON.stringify({ folders: ['z', 'a'], items: { 'c:a': 'a', 'c:z': 'z' } }));
  // a composition is not a table
  const doc = { version: 2, elements: [] };
  assert.equal(formatFile('compositions/a.json', doc), JSON.stringify(doc, null, 2) + '\n');
  // the value given is left as it was
  assert.deepEqual(Object.keys(v), ['b', 'B', 'a', 'é', '-x']);
});
