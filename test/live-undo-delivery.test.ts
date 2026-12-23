// #1593. Delay the reversal on the wire while the room accepts another writer.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { formatFile, type Applied, type Change } from '../core/sync-patch.ts';
import { Dropped } from '../ops/live-dropped.ts';
import { head } from '../ops/history.ts';
import { parseTsx } from '../ops/tsx-parse.ts';
import { member, edit, ready, until, file } from './collaboration-member.ts';
import { memoryRoom, virtualClock } from './live-room.ts';

virtualClock();

async function pair(t: TestContext, keep?: number) {
  const room = memoryRoom('owner', keep, 'org_team');
  const a = member(t, room, 'A', true);
  await ready(room, [a], 1);
  const b = member(t, room, 'B');
  const members = [a, b];
  await ready(room, members, 1);
  const check = async (x: number, y: number) => {
    const cold = member(t, room, 'C');
    await ready(room, [...members, cold], room.saved.rev);
    const bytes = formatFile(file, room.saved.files[file]);
    const attrs = parseTsx(bytes).root[0].children[0].children[0].attrs;
    assert.deepEqual([attrs.x, attrs.y], ['{' + x + '}', '{' + y + '}']);
    for (const m of [...members, cold]) assert.equal(fs.readFileSync(path.join(m.dir, file), 'utf8'), bytes);
  };
  return { a, b, members, room, check };
}

for (const kind of ['undo', 'redo'])
  test(kind + ' cannot cross a peer edit away and back, even when no field survives', async (t) => {
    const { a, b, members, room, check } = await pair(t);
    await edit(a, 100);
    await ready(room, members, 2);
    if (kind === 'redo') {
      await a.run('undo');
      await ready(room, members, 3);
    }
    const base = room.saved.rev;
    const original = kind === 'undo' ? 100 : 0;
    a.hold(true);
    await a.run(kind);
    await until(members, () => a.up.length === 1);
    await edit(b, 400);
    await ready(room, [b], base + 1);
    await edit(b, original);
    await ready(room, [b], base + 2);
    await until(members, () => a.down.length === 2);
    while (a.down.length) a.down.shift()!();
    await a.sync.idle();
    a.hold(false);
    a.replay();
    await ready(room, members, base + 3);
    const answer = room.applied.at(-1)!;
    assert.deepEqual(answer.changes, []);
    assert.equal(answer.dropped, 1);
    assert.deepEqual(answer.skipped, [0], 'the room names the reversal it skipped');
    // A says the reversal did not take, by file and element, and not as an edit with no place left (#2051)
    assert.deepEqual(a.sync.status().undoSkipped, [{ file, at: 'layer/bar', rev: base + 3 }]);
    assert.equal(a.sync.status().dropped, undefined);
    assert.equal(a.sync.status().aside, undefined);
    assert.equal(head(a.ctx.project)?.synced, true);
    assert.deepEqual(await a.run('undo_state'), { undo: null, redo: null });
    await check(original, 0);
  });

test('an unacknowledged undo retains its original revision across a restart and only its surviving field can be redone', async (t) => {
  const { a, b, members, room, check } = await pair(t);
  await edit(a, 100, 200);
  await ready(room, members, 2);
  a.hold(true);
  await a.run('undo');
  await until(members, () => a.up.length === 1);
  await edit(b, 400);
  await until(members, () => a.down.length === 1);
  a.down.shift()!();
  await ready(room, members, 3);
  // The saved shadow now contains B's edit, but A's undo was issued against revision 2.
  room.restart();
  a.restart();
  a.hold(false);
  await ready(room, members, 4);
  const answer = room.applied.at(-1)!;
  assert.equal(answer.dropped, 1);
  assert.deepEqual(
    answer.changes.map((c) => c.path.at(-1)),
    ['y'],
  );
  // the undo sent again after the restart: its skipped field is said as such, not as an edit with no place (#2051)
  assert.deepEqual(a.sync.status().undoSkipped, [{ file, at: 'layer/bar', rev: 4 }]);
  assert.equal(a.sync.status().dropped, undefined);
  await a.run('redo');
  await ready(room, members, 5);
  assert.deepEqual(
    room.applied.at(-1)!.changes.map((c) => c.path.at(-1)),
    ['y'],
  );
  await check(400, 200);
});

test('a reversal waiting behind an earlier send keeps its revision, while an ordinary edit in the same send still wins', async (t) => {
  const { a, b, members, room, check } = await pair(t);
  await edit(a, 100, 200);
  await ready(room, members, 2);
  a.hold(true);
  await a.run('put_strings', { lang: 'en', strings: { word: 'here' } });
  await until(members, () => a.up.length === 1);
  await a.run('undo');
  await a.run('undo');
  await a.run('set_tsx_attr', { path: file, element: 'bar', attr: 'y', value: '{300}' });
  await edit(b, 400, 500);
  await until(members, () => a.down.length === 1);
  a.down.shift()!();
  await ready(room, members, 3);
  a.hold(false);
  await ready(room, members, 5);
  const answer = room.applied.at(-1)!;
  assert.equal(answer.dropped, 1);
  assert.deepEqual(
    answer.changes.filter((c) => c.file === file).map((c) => c.path.at(-1)),
    ['y'],
  );
  await check(400, 300);
});

test('without a complete log the room skips only the reversal, even when the current value looks safe', async () => {
  const room = memoryRoom('u1', 1);
  const who = { id: 'u1', admin: false };
  const file = 'assets/card.json';
  await room.core.receive('a', who, { t: 'hello' });
  await room.core.receive('a', who, { t: 'change', seq: 1, changes: [{ file, path: [], value: { x: 100, y: 200 } }] });
  await room.core.receive('b', who, { t: 'change', seq: 1, changes: [{ file, path: ['x'], value: 400 }] });
  await room.core.receive('b', who, { t: 'change', seq: 2, changes: [{ file, path: ['x'], value: 100 }] });
  room.restart();
  await room.core.receive('a', who, {
    t: 'change',
    seq: 2,
    undo: { rev: 1, indexes: [0] },
    changes: [
      { file, path: ['x'], value: 0 },
      { file, path: ['y'], value: 300 },
    ],
  });
  assert.deepEqual(room.saved.files[file], { x: 100, y: 300 });
  assert.equal(room.applied.at(-1)?.dropped, 1);
});

test('the room names, by index, the reversal fields it skipped, and not its ordinary edits or those it applied (#2051)', async () => {
  const room = memoryRoom('u1');
  const who = { id: 'u1', admin: false };
  const file = 'assets/card.json';
  await room.core.receive('a', who, { t: 'hello' });
  await room.core.receive('a', who, { t: 'change', seq: 1, changes: [{ file, path: [], value: { x: 100, y: 200, z: 1 } }] });
  await room.core.receive('b', who, { t: 'change', seq: 1, changes: [{ file, path: ['y'], value: 400 }] });
  await room.core.receive('a', who, {
    t: 'change',
    seq: 2,
    undo: { rev: 1, indexes: [0, 1] },
    changes: [
      { file, path: ['x'], value: 0 },
      { file, path: ['y'], value: 0 },
      { file, path: ['z'], value: 2 },
    ],
  });
  assert.deepEqual(room.saved.files[file], { x: 0, y: 400, z: 2 });
  assert.equal(room.applied.at(-1)?.dropped, 1);
  assert.deepEqual(room.applied.at(-1)?.skipped, [1]);
  await room.core.receive('a', who, { t: 'change', seq: 3, changes: [{ file, path: ['x'], value: 5 }] });
  assert.equal(room.applied.at(-1)?.skipped, undefined, 'nothing skipped: nothing said');
});

test('an undo edited again here before the room answered that it skipped it is not said as one that did not take (#2051)', async (t) => {
  const { a, b, members, room, check } = await pair(t);
  await edit(a, 100);
  await ready(room, members, 2);
  a.hold(true);
  await a.run('undo');
  await until(members, () => a.up.length === 1);
  await edit(b, 400);
  await ready(room, [b], 3);
  await until(members, () => a.down.length === 1);
  // the person sets the same place again while the undo waits for its answer: the newer edit is what they meant
  await edit(a, 7);
  a.hold(false);
  await ready(room, members, 5);
  assert.deepEqual(room.applied.at(-2)?.skipped, [0], 'the room skipped the undo');
  assert.equal(a.sync.status().undoSkipped, undefined);
  assert.equal(a.sync.status().dropped, undefined);
  await check(7, 0);
});

test('one answer with a skipped undo and an edit with no place counts only the edit as dropped (#2051)', async (t) => {
  const room = memoryRoom('u1');
  const who = { id: 'u1', admin: false };
  const json = 'assets/card.json';
  await room.core.receive('a', who, { t: 'hello' });
  await room.core.receive('a', who, { t: 'change', seq: 1, changes: [{ file: json, path: [], value: { x: 100, y: 200, w: { v: 1 } } }] });
  await room.core.receive('b', who, {
    t: 'change',
    seq: 1,
    changes: [
      { file: json, path: ['x'], value: 400 },
      { file: json, path: ['w'], del: true },
    ],
  });
  const sent: Change[] = [
    { file: json, path: ['x'], value: 0 },
    { file: json, path: ['w', 'v'], value: 2 },
  ];
  await room.core.receive('a', who, { t: 'change', seq: 2, undo: { rev: 1, indexes: [0] }, changes: sent });
  const answer = room.applied.at(-1)!;
  assert.equal(answer.dropped, 2);
  assert.deepEqual(answer.skipped, [0]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-dropped-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mixed = new Dropped(() => dir);
  mixed.answered(answer, [sent[0]!]);
  assert.deepEqual(mixed.status(), { dropped: 1, undoSkipped: [{ file: json, at: '/x', rev: answer.rev }] });
  // a room from before names no skipped reversal: everything it could not apply is counted, as it was
  const old = new Dropped(() => dir);
  const { skipped: _, ...before } = answer;
  old.answered(before as Applied, []);
  assert.deepEqual(old.status(), { dropped: 2 });
});

for (const partial of [false, true])
  test('a peer setting the same value as an undo owns it after restart' + (partial ? ' and the other field still redoes' : ''), async (t) => {
    const { a, b, members, room, check } = await pair(t);
    await edit(a, 100, partial ? 200 : undefined);
    await ready(room, members, 2);
    a.hold(true);
    await a.run('undo');
    await until(members, () => a.up.length === 1);
    await edit(b, 0);
    await until(members, () => a.down.length === 1);
    a.down.shift()!();
    await ready(room, members, 3);
    a.hold(false);
    await ready(room, members, 4);
    assert.equal(room.applied.at(-1)?.dropped, 1);
    a.restart();
    await ready(room, members, 4);
    if (partial) {
      await a.run('redo');
      await ready(room, members, 5);
      assert.deepEqual(
        room.applied.at(-1)!.changes.map((c) => c.path.at(-1)),
        ['y'],
      );
    } else {
      assert.deepEqual(await a.run('undo_state'), { undo: null, redo: null });
      await assert.rejects(a.run('redo'), /nothing to redo/);
    }
    await check(0, partial ? 200 : 0);
  });

for (const peer of [true, false])
  test('full state after a lost answer ' + (peer ? 'protects the matching peer edit' : 'keeps an accepted undo reversible'), async (t) => {
    const { a, b, room, members, check } = await pair(t, 1);
    await edit(a, 100, 200);
    await ready(room, members, 2);
    a.hold(true);
    await a.run('undo');
    await until(members, () => a.up.length === 1);
    if (peer) await edit(b, 0);
    else await b.run('put_strings', { lang: 'en', strings: { word: 'peer' } });
    await ready(room, [b], 3);
    a.up.shift()!();
    await ready(room, [b], 4);
    await until(members, () => a.down.length === 2);
    room.restart();
    a.restart();
    a.hold(false);
    await ready(room, members, 4);
    assert.equal(room.joins.at(-1), 'state');
    // the answer lost, the full state names what the room skipped: said as an undo that did not take (#2051)
    assert.deepEqual(a.sync.status().undoSkipped, peer ? [{ file, at: 'layer/bar', rev: 4 }] : undefined);
    assert.equal(a.sync.status().dropped, undefined);
    await a.run('redo');
    await ready(room, members, 5);
    await check(peer ? 0 : 100, 200);
  });
