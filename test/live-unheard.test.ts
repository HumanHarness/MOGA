// Writes the folder's watcher never reported (a Mac's FSEvents drops events in a burst; an edit outside MOGA): live sync
// finds them by their stamps (ops/live-stamps.ts), sends them, and never writes the room's change over them
// (formal/sync/Room.tla, the Deaf configs). The copies hear nothing from any watcher here: only what noteWrite is told.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LiveSync } from '../ops/live-sync.ts';
import { RESCAN_MS } from '../ops/live-stamps.ts';
import { memoryRoom, project, settle, tick, write } from './live-room.ts';

async function until(cond: () => boolean, ms = 5000) {
  for (const end = Date.now() + ms; !cond() && Date.now() < end;) await tick();
}
const read = (dir: string, f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const comp = { meta: { title: 'Launch' }, scenes: [{ id: 's1', layers: [{ id: 'a', props: { x: 1 } }] }] };

async function pair() {
  const room = memoryRoom();
  const connect = () => room.connect('good');
  const one = new LiveSync(project({ 'moga.json': { name: 'P' }, 'compositions/main.json': comp }), 'room-0001', { token: () => 'good', connect, gather: 0 });
  one.start();
  await settle();
  const two = new LiveSync(project({ 'moga.json': { name: 'empty' } }), 'room-0001', { token: () => 'good', connect, gather: 0 });
  two.start();
  await settle();
  return { one, two };
}

test('a write nothing at all reported is still sent, within the rescan', async () => {
  const { one, two } = await pair();
  // every event of the burst dropped, the lock's too: only the copy's own look at its files finds it
  const c = structuredClone(comp);
  c.scenes[0]!.layers[0]!.props.x = 71;
  fs.writeFileSync(path.join(one.dir, 'compositions/main.json'), JSON.stringify(c, null, 2) + '\n');
  await until(() => read(two.dir, 'compositions/main.json').scenes[0].layers[0].props.x === 71, RESCAN_MS * 3);
  assert.equal(read(two.dir, 'compositions/main.json').scenes[0].layers[0].props.x, 71);
  one.stop();
  two.stop();
});

test("a write nothing reported is kept when another copy's change to the same file comes in first", async () => {
  const { one, two } = await pair();
  // one's edit, unreported; two's edit of another prop of the same file reaches one before any look at its files
  const mine = structuredClone(comp);
  mine.scenes[0]!.layers[0]!.props.x = 72;
  fs.writeFileSync(path.join(one.dir, 'compositions/main.json'), JSON.stringify(mine, null, 2) + '\n');
  const theirs = structuredClone(comp);
  (theirs.meta as { title: string }).title = 'Theirs';
  write(two, 'compositions/main.json', theirs);
  await settle();
  // measured before the room's change was written over it: still here, and on its way to the other copy
  assert.equal(read(one.dir, 'compositions/main.json').scenes[0].layers[0].props.x, 72);
  assert.equal(read(one.dir, 'compositions/main.json').meta.title, 'Theirs');
  await until(() => read(two.dir, 'compositions/main.json').scenes[0].layers[0].props.x === 72);
  assert.equal(read(two.dir, 'compositions/main.json').scenes[0].layers[0].props.x, 72);
  one.stop();
  two.stop();
});
