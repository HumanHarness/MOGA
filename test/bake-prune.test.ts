// out/baked/ keeps within its budget (ops/registry/bake.ts): the segments least recently baked or asked for go first,
// and never one the bake just made or was asked for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { frameRank, pruneBakeFrames } from '../ops/bake-frames.ts';
import { prune } from '../ops/bake-store.ts';
import { bakeSegmentKeyer } from '../core/bake-key.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';

test('a full bake folder drops its oldest segments, never the ones just asked for', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-prune-'));
  ['a', 'b', 'c', 'd'].forEach((n, i) => {
    const f = path.join(dir, `${n}.mp4`);
    fs.writeFileSync(f, Buffer.alloc(100));
    fs.utimesSync(f, new Date(1e12 + i * 1000), new Date(1e12 + i * 1000));
  });
  fs.writeFileSync(path.join(dir, 'index.json'), '{}');
  prune(dir, new Set(['a.mp4']), 250);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['a.mp4', 'd.mp4', 'index.json']);
  fs.rmSync(dir, { recursive: true });
});

test('WebKit intermediates obey both the byte and entry limits and leave a pending write alone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-frame-budget-'));
  for (let n = 0; n < 4097; n++) fs.writeFileSync(path.join(dir, n + '.rgba.z'), 'x');
  const pending = 'a'.repeat(64) + '.rgba.z.' + process.pid + '.1.part';
  fs.writeFileSync(path.join(dir, pending), 'unfinished');
  fs.writeFileSync(path.join(dir, 'b'.repeat(64) + '.rgba.z.2147483647.2.part'), 'orphan');
  assert.deepEqual(pruneBakeFrames(dir, 2 ** 30), { bytes: 4096, removed: true, full: false });
  // Past its byte budget the folder drops to four fifths of it at once.
  assert.deepEqual(pruneBakeFrames(dir, 2), { bytes: 1, removed: true, full: false });
  assert.equal(fs.readdirSync(dir).length, 2);
  assert.equal(fs.readFileSync(path.join(dir, pending), 'utf8'), 'unfinished');
  fs.rmSync(dir, { recursive: true });
});

test('past the budget, frame preview drops stale frames, then the farthest from the playhead, and says when only nearer ones are left', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-frame-order-'));
  const name = (s: string) => s.repeat(64) + '.rgba.z';
  // Ten frames of 10 bytes: a, b of no current revision (a used longest ago), c to j at distances 0 to 7.
  const at = (f: string, t: number) => fs.utimesSync(path.join(dir, f), new Date(1e12 + t), new Date(1e12 + t));
  'abcdefghij'.split('').forEach((s, i) => {
    fs.writeFileSync(path.join(dir, name(s)), Buffer.alloc(10));
    at(name(s), i * 1000);
  });
  at(name('a'), 0);
  at(name('b'), 9e6);
  const rank = (f: string) => ('cdefghij'.includes(f[0]!) ? 'cdefghij'.indexOf(f[0]!) : undefined);
  const left = () =>
    fs
      .readdirSync(dir)
      .map((f) => f[0])
      .sort()
      .join('');
  // Within the budget nothing goes.
  assert.deepEqual(pruneBakeFrames(dir, 100, true, { rank, limit: 2 }), { bytes: 100, removed: false, full: false });
  // 100 bytes into 90: down to 72, so three frames go, stale ones first (both, even the one used just now), then j.
  assert.deepEqual(pruneBakeFrames(dir, 90, true, { rank, limit: 2 }), { bytes: 70, removed: true, full: false });
  assert.equal(left(), 'cdefghi');
  // Into 30 with the second being baked at distance 2: e (2) and nearer stay; the farthest go first, and the bake stops.
  assert.deepEqual(pruneBakeFrames(dir, 25, true, { rank, limit: 2 }), { bytes: 30, removed: true, full: true });
  assert.equal(left(), 'cde');
  fs.rmSync(dir, { recursive: true });
});

test('the bake budget retains published seconds ahead of optional capture inputs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-total-budget-'));
  const frames = path.join(dir, 'frames');
  fs.mkdirSync(frames);
  fs.writeFileSync(path.join(dir, 'play.mp4'), Buffer.alloc(100));
  fs.writeFileSync(path.join(frames, 'a.rgba.z'), Buffer.alloc(50));
  assert.equal(prune(dir, new Set(), 125, true), true);
  assert.ok(fs.existsSync(path.join(dir, 'play.mp4')));
  assert.deepEqual(fs.readdirSync(frames), []);
  fs.rmSync(dir, { recursive: true });
});

test('bake_status restores each preview size from completed files and rechecks edited seconds', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bake-status-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'compositions'));
  fs.writeFileSync(path.join(dir, 'moga.json'), JSON.stringify({ name: 'Cache' }));
  const film = (x: number) => ({
    version: 2,
    meta: { width: 320, height: 180, fps: 30, duration: 2 },
    elements: [
      { id: 'first', type: 'composition', start: 0, end: 1, elements: [{ id: 'a', type: 'shape', props: { x: 30, w: 20, h: 20 } }] },
      { id: 'second', type: 'composition', start: 1, end: 2, elements: [{ id: 'b', type: 'shape', props: { x, w: 20, h: 20 } }] },
    ],
  });
  const file = path.join(dir, 'compositions', 'main.json');
  fs.writeFileSync(file, JSON.stringify(film(80)));
  const ctx = createContext(dir);
  const target = { composition: 'main', theme: 'light' };
  const status = (scale: number) => registry.run('bake_status', { ...target, scale }, ctx);
  const c = ctx.project.compiled(target);
  const cache = path.join(ctx.outDir, 'baked');
  assert.deepEqual(await status(0.5), { seconds: 2, baked: [] });
  assert.equal(fs.existsSync(cache), false);
  fs.mkdirSync(cache, { recursive: true });
  const half = bakeSegmentKeyer(c, 'light', 'full', 0.5);
  const quarter = bakeSegmentKeyer(c, 'light', 'full', 0.25);
  for (const key of [half(0), half(1), quarter(1)]) fs.writeFileSync(path.join(cache, key + '.mp4'), 'finished');
  fs.writeFileSync(path.join(cache, quarter(0) + '.mp4.1.part'), 'writing');
  assert.deepEqual(await status(0.5), { seconds: 2, baked: [0, 1] });
  // A shutdown just after publishing the files can leave the stage's index behind.
  const index = path.join(cache, 'index.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(index, 'utf8')).segments, [half(0), half(1), quarter(1)].sort());
  const published = fs.statSync(index).mtimeMs;
  assert.deepEqual(await status(0.25), { seconds: 2, baked: [1] });
  assert.deepEqual(await status(0.5), { seconds: 2, baked: [0, 1] });
  assert.equal(fs.statSync(index).mtimeMs, published);
  fs.rmSync(path.join(cache, quarter(1) + '.mp4'));
  assert.deepEqual(await status(0.25), { seconds: 2, baked: [] });
  assert.deepEqual(JSON.parse(fs.readFileSync(index, 'utf8')).segments, [half(0), half(1)].sort());
  fs.writeFileSync(file, JSON.stringify(film(120)));
  assert.deepEqual(await registry.run('bake_status', { ...target, scale: 0.5 }, createContext(dir)), { seconds: 2, baked: [0] });
});

test('past the budget, frames of a second that plays live in time go before any nearer the playhead', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-frame-live-'));
  // Six frames of 10 bytes at 2 fps: seconds 0, 1 and 2. The playhead is at frame 0; second 0 plays live in time.
  const rank = frameRank(0, 2, new Set([0]));
  const names = 'abcdef'.split('');
  for (const s of names) fs.writeFileSync(path.join(dir, s.repeat(64) + '.rgba.z'), Buffer.alloc(10));
  const order = { rank: (f: string) => rank(names.indexOf(f[0]!)), limit: 2 };
  assert.ok(rank(0) > rank(5), 'a live frame at the playhead ranks past the farthest');
  // 40 bytes allowed, so down to 32: the two frames of second 0 go, then the farthest, f.
  pruneBakeFrames(dir, 40, true, order);
  assert.deepEqual(
    fs
      .readdirSync(dir)
      .map((f) => f[0])
      .sort()
      .join(''),
    'cde',
  );
  fs.rmSync(dir, { recursive: true });
});
