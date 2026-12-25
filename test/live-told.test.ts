// Live sync tells the Studio's event streams when its status changes (ops/live-told.ts, #2815): a dropped link at once,
// a run of edits at most once a second, and never leaving the Studio with a status older than the last change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LiveSync, type SyncStatus } from '../ops/live-sync.ts';
import { tellStatus } from '../ops/live-told.ts';
import { STATUS_FILE } from '../core/sync-told.ts';
import { F, memoryRoom, project, settle, tick, virtualClock, wait, write } from './live-room.ts';

virtualClock();

/** A copy joined to a room, and a Studio that asks for its status each time it is told and only then. */
async function studio(room: ReturnType<typeof memoryRoom>) {
  const dir = project({ 'moga.json': { name: 'P' }, [F]: { x: 0 } });
  const told: number[] = [];
  let shown: SyncStatus | undefined;
  const sync = new LiveSync(dir, 'room-2815', {
    token: () => 'good',
    connect: () => room.connect('good'),
    gather: 0,
    onState: (s) =>
      tellStatus(dir, s, (_, file) => {
        if (file !== STATUS_FILE) return;
        told.push(Date.now());
        shown = structuredClone(sync.status());
      }),
  });
  sync.start();
  await settle();
  await wait(3000); // a change is owed no longer
  return { sync, told, shown: () => shown! };
}

test('a dropped link is told at once, and its return', async () => {
  const room = memoryRoom();
  const s = await studio(room);
  assert.equal(s.shown().state, 'live');
  const at = Date.now();
  room.drop();
  await settle();
  assert.equal(s.shown().state, 'offline');
  assert.ok(s.told.at(-1)! - at <= 100, 'told as the link dropped');
  for (let i = 0; i < 4000 && s.sync.status().state !== 'live'; i++) await tick();
  await wait(1100);
  assert.equal(s.shown().state, 'live', 'told it is back');
  s.sync.stop();
});

test('a run of edits is told at most once a second, and its end always', async () => {
  const s = await studio(memoryRoom());
  s.told.length = 0;
  for (let i = 1; i <= 60; i++) {
    write(s.sync, F, { x: i });
    await wait(50);
  }
  await wait(1100);
  assert.ok(s.told.length > 1, 'told while the edits went');
  for (let i = 1; i < s.told.length; i++) assert.ok(s.told[i]! - s.told[i - 1]! >= 1000, `told again after ${s.told[i]! - s.told[i - 1]!} ms`);
  const now = s.sync.status();
  assert.equal(now.unconfirmed, undefined);
  assert.equal(now.since, undefined, 'nothing waits any more');
  assert.deepEqual(
    [s.shown().state, s.shown().pending, s.shown().unconfirmed],
    [now.state, now.pending, now.unconfirmed],
    'the last status told is the status',
  );
  s.sync.stop();
});
