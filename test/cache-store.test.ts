// MOGA's caches on disk (ops/disk-budget.ts, ops/cache-store.ts): a frame is published only whole, a sweep lets go of
// what was used longest ago but never what is in use, clean keeps what a render running now uses, and what a killed
// process was writing goes while a live writer's never does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cacheFolder, publish, sweepFolder } from '../ops/cache-store.ts';
import { IN_USE_MS, leftBehind, renderFrameBudget } from '../ops/disk-budget.ts';
import { Effect } from 'effect';

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cache-store-'));
const put = (dir: string, name: string, bytes: number, ago: number) => {
  const f = path.join(dir, name);
  fs.writeFileSync(f, Buffer.alloc(bytes));
  const t = new Date(Date.now() - ago);
  fs.utimesSync(f, t, t);
};
/** A pid no process has. */
const deadPid = () => {
  for (let pid = 4_000_000; ; pid++)
    try {
      process.kill(pid, 0);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ESRCH') return pid;
    }
};

test('a file is published whole; a failed or stopped write leaves nothing', async () => {
  const dir = folder();
  const file = path.join(dir, 'a.jpg');
  assert.equal(await Effect.runPromise(publish(file, (tmp) => fs.writeFileSync(tmp, 'x'))), true);
  assert.equal(await Effect.runPromise(publish(path.join(dir, 'b.jpg'), (tmp) => (fs.writeFileSync(tmp, 'x'), false))), false);
  await assert.rejects(Effect.runPromise(publish(path.join(dir, 'c.jpg'), async (tmp) => (fs.writeFileSync(tmp, 'x'), Promise.reject(new Error('stopped'))))));
  assert.deepEqual(fs.readdirSync(dir), ['a.jpg']);
});

test('a sweep lets go of the files used longest ago, never one in use', () => {
  const dir = folder();
  put(dir, 'old.jpg', 400, 3 * 3_600_000);
  put(dir, 'older.jpg', 400, 5 * 3_600_000);
  put(dir, 'busy.jpg', 400, 10_000);
  const r = sweepFolder(dir, 600);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['busy.jpg']);
  assert.equal(r.removed, 2);
  // past the budget, but in use: stays
  assert.equal(sweepFolder(dir, 0).removed, 0);
  assert.deepEqual(fs.readdirSync(dir), ['busy.jpg']);
});

test('the frame cache touches what a render asks for, so it is the last to go, and clear keeps what is in use', async () => {
  const dir = folder();
  const cache = cacheFolder(dir, () => 500, '.jpg');
  put(dir, 'k1.jpg', 300, 2 * IN_USE_MS);
  put(dir, 'k2.jpg', 300, 3 * IN_USE_MS);
  assert.equal(cache.has('k2'), true);
  assert.equal(cache.has('k3'), false);
  let told = 0;
  await cache.put('k3', Buffer.alloc(10), () => told++);
  assert.equal(told, 1);
  await cache.settle();
  assert.deepEqual(fs.readdirSync(dir).sort(), ['k2.jpg', 'k3.jpg']);
  put(dir, 'idle.jpg', 50, 2 * IN_USE_MS);
  assert.deepEqual(await cache.clear(true), { bytes: 0, removed: 1, freed: 50 });
  assert.equal(fs.existsSync(path.join(dir, 'idle.jpg')), true);
  assert.equal((await cache.clear()).removed, 1);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['k2.jpg', 'k3.jpg']);
});

test('what a killed process was writing goes; a live writer’s never does', () => {
  const dir = folder();
  const dead = deadPid();
  put(dir, `k.jpg.${dead}.3.tmp`, 10, 0);
  put(dir, `k.mp4.${dead}.1.part`, 10, 0);
  put(dir, `k.jpg.${process.pid}.4.tmp`, 10, 0);
  put(dir, `k.jpg.${process.ppid}.5.part`, 10, 0);
  sweepFolder(dir, Infinity);
  assert.deepEqual(fs.readdirSync(dir).sort(), [`k.jpg.${process.pid}.4.tmp`, `k.jpg.${process.ppid}.5.part`].sort());
  const now = Date.now();
  assert.equal(leftBehind(`pcm.f32.${dead}.part`, now, now), true);
  assert.equal(leftBehind(`.part-${dead}.mp4`, now, now), true);
  assert.equal(leftBehind('.part-a1B2c3', now - 2 * 3_600_000, now), true);
  assert.equal(leftBehind('.part-a1B2c3', now - 60_000, now), false);
  assert.equal(leftBehind('000001.jpg', now - 9 * 3_600_000, now), false);
});

test('the frame cache takes 5 % of the disk, 2–16 GiB; MOGA_FRAME_CACHE_MB sets it', () => {
  const b = renderFrameBudget(os.tmpdir());
  assert.ok(b >= 2 * 2 ** 30 && b <= 16 * 2 ** 30, String(b));
  process.env.MOGA_FRAME_CACHE_MB = '100';
  try {
    assert.equal(renderFrameBudget(os.tmpdir()), 100 * 2 ** 20);
  } finally {
    delete process.env.MOGA_FRAME_CACHE_MB;
  }
});
