// A copy that joins a room it has agreed on no project with yet (just saved to the cloud, or opened from it) keeps what
// changed here since it started, on top of the room's project (docs/decisions/sync.md#layers, formal/system KeepBase).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync, type Agreed } from '../ops/live-sync.ts';
import { memoryRoom, project, settle, write } from './live-room.ts';

const read = (dir: string, f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const comp = { meta: { title: 'Launch' }, scenes: [{ id: 's1', layers: [{ id: 'a', props: { x: 1 } }] }] };
const files = { 'moga.json': { name: 'P' }, 'compositions/main.json': comp };

test('an edit made before the room answers is kept on top of the project the room has', async () => {
  const room = memoryRoom();
  // another device opened the same cloud save first and started the room, then changed the title
  const other = new LiveSync(project(files), 'room-0001', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  other.start();
  await settle();
  write(other, 'moga.json', { name: 'P', note: 'from the other device' });
  await settle();
  // this device starts from the same save; an edit lands before its hello is answered
  const here = new LiveSync(project(files), 'room-0001', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  write(here, 'compositions/main.json', { ...comp, meta: { title: 'edited while joining' } });
  here.start();
  await settle();
  await settle();
  assert.equal(read(here.dir, 'compositions/main.json').meta.title, 'edited while joining');
  assert.equal(read(other.dir, 'compositions/main.json').meta.title, 'edited while joining');
  assert.equal(read(here.dir, 'moga.json').note, 'from the other device');
  here.stop();
  other.stop();
});

test('restarted before its first upload reached the room, a copy keeps what changed since its save, not the whole save', async () => {
  const room = memoryRoom();
  const dir = project(files);
  // what it kept: no project agreed yet, and the save it started from
  const kept: Agreed = { rev: 0, files: {}, base: { 'moga.json': { name: 'P' }, 'compositions/main.json': comp } };
  // meanwhile another device started the room from the same save and changed the title
  const other = new LiveSync(project(files), 'room-0001', { token: () => 'good', connect: () => room.connect('good'), gather: 0 });
  other.start();
  await settle();
  write(other, 'compositions/main.json', { ...comp, meta: { title: 'newer, from the other device' } });
  await settle();
  // this device edited something else while away
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'P', note: 'offline here' }));
  const back = new LiveSync(dir, 'room-0001', { token: () => 'good', connect: () => room.connect('good'), gather: 0, agreed: kept });
  back.start();
  await settle();
  await settle();
  assert.equal(read(other.dir, 'compositions/main.json').meta.title, 'newer, from the other device');
  assert.equal(read(dir, 'compositions/main.json').meta.title, 'newer, from the other device');
  assert.equal(read(other.dir, 'moga.json').note, 'offline here');
  back.stop();
  other.stop();
});
