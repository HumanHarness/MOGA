// A synced copy on the one watch of its project (ops/project-watch.ts, wired as ops/live-sync.ts openCopy does): what is
// written there without MOGA reaches the room once it rests and is recorded, and the room's own change is not recorded
// again. On the real clock, as the system's folder watcher tells it at its own time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as history from '../ops/history.ts';
import { LiveSync } from '../ops/live-sync.ts';
import { Project } from '../ops/project.ts';
import { watchProject } from '../ops/project-watch.ts';
import { memoryRoom, project, settle, tick } from './live-room.ts';

async function until(cond: () => boolean, ms = 5000) {
  for (const end = Date.now() + ms; !cond() && Date.now() < end;) await tick();
}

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
