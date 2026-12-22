// Writes the folder's watcher never reported (a Mac's FSEvents drops events in a burst; an edit outside MOGA): live sync
// finds them by their stamps (ops/live-stamps.ts), sends them, and never writes the room's change over them
// (formal/sync/Room.tla, the Deaf configs). The copies hear nothing from any watcher here: only what noteWrite is told.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as history from '../ops/history.ts';
import { LiveSync } from '../ops/live-sync.ts';
import { Project } from '../ops/project.ts';
import { watchProject } from '../ops/project-watch.ts';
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

test('a copy on the one watch of its project sends a change once it rests and is recorded, and records its own bytes of it once', async (t) => {
  const room = memoryRoom();
  const f = 'compositions/shot.tsx';
  const shot = (text: string, pad = '') =>
    `export default (\n  <Composition id="shot" duration={1} fps={30} height={100} width={100}>\n    <Text id="title" ${pad}text="${text}" />\n  </Composition>\n);\n`;
  const dir = project({ 'moga.json': { name: 'P' } });
  fs.mkdirSync(path.join(dir, 'compositions'), { recursive: true });
  fs.writeFileSync(path.join(dir, f), shot('one'));
  const p = new Project(dir);
  history.checkpoint(p);
  const { watch, leave } = watchProject(dir);
  const o = { token: () => 'good', connect: () => room.connect('good'), gather: 0 };
  // wired as ops/live-sync.ts openCopy does
  const here = new LiveSync(dir, 'room-0001', {
    ...o,
    stamps: watch.stamps,
    holds: watch.pending,
    lock: (fn) => history.exclusiveAfter(dir, fn),
    commit: () => void history.record(p, { author: { kind: 'person' }, op: 'edit', message: 'theirs', synced: true }),
  });
  const off = watch.synced(({ files, broken }) => [...files, ...broken].forEach((x) => here.noteWrite(path.join(dir, x))));
  here.start();
  await settle();
  const there = new LiveSync(project({ 'moga.json': { name: 'empty' } }), 'room-0001', o);
  there.start();
  await settle();
  t.after(() => (off(), here.stop(), there.stop(), leave()));
  const other = () => fs.readFileSync(path.join(there.dir, f), 'utf8');
  await until(() => fs.existsSync(path.join(there.dir, f)));
  // a tool writing in steps, the last in a layout of its own
  const n = history.commits(p).length;
  const seen = new Set<string>();
  for (const text of [shot('two').slice(0, 100), shot('two'), shot('three', '  ')]) {
    fs.writeFileSync(path.join(dir, f), text);
    await tick();
    seen.add(other());
  }
  assert.deepEqual([...seen], [shot('one')], 'nothing of it is sent while it is being written');
  await until(() => other() === shot('three'));
  assert.equal(other(), shot('three'));
  assert.equal(fs.readFileSync(path.join(dir, f), 'utf8'), shot('three'));
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(
    history
      .commits(p)
      .slice(n)
      .map((c) => c.op),
    ['outside'],
  );
  // and the other copy's change here is its own, never recorded as made outside
  fs.writeFileSync(path.join(there.dir, f), shot('from there'));
  there.noteWrite(path.join(there.dir, f));
  await until(() => fs.readFileSync(path.join(dir, f), 'utf8') === shot('from there'));
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(
    history
      .commits(p)
      .slice(n)
      .map((c) => [c.op, !!c.synced]),
    [
      ['outside', false],
      ['edit', true],
    ],
  );
});
