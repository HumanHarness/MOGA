// How the preview plays when frames come late (runtime/pace.ts) and what it keeps of the frames around the playhead
// (runtime/frame-cache.ts): never a frame skipped, a stall instead, quality stepping down and back up, and a cache
// that keeps what is near the playhead. Driven with a clock of their own, so every step is exact.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLUR, Pacer, Quality, play } from '../runtime/pace.ts';
import { FrameCache, prefetcher } from '../runtime/frame-cache.ts';

test('frames on time play on the clock, one each', () => {
  const p = new Pacer(60, 100);
  assert.deepEqual(p.step(0), { frame: 100 });
  assert.equal(p.step(0.005), null, 'nothing due yet');
  assert.deepEqual(p.step(1 / 60), { frame: 101 });
  assert.equal(p.stalls, 0);
});

test('drawing that falls behind stalls instead of skipping, and resumes once frames come on time', () => {
  const p = new Pacer(60, 0, 3, 4);
  p.step(0);
  // the clock is 10 frames on: still only the next frame, and playing stalls
  assert.deepEqual(p.step(10 / 60), { frame: 1, stall: true });
  assert.equal(p.stalled, true);
  p.anchor(1);
  // stalled, the clock counts from the frame drawn: each next frame is due a frame later, never one skipped
  const frames: number[] = [];
  let resumed = false;
  for (let k = 2; k < 12 && !resumed; k++) {
    const s = p.step(1 / 60)!;
    frames.push(s.frame);
    resumed = !!s.resume;
    p.anchor(s.frame);
  }
  assert.deepEqual(frames, [2, 3, 4, 5]);
  assert.equal(resumed, true);
  assert.equal(p.stalled, false);
  assert.equal(p.stalls, 1);
});

test('quality steps down while frames are late, and climbs back once they are not', () => {
  const q = new Quality(3, 8);
  for (let i = 0; i < 4; i++) q.frame(40, 16.7);
  assert.equal(q.level, 1, 'down a step after a quarter of a window late');
  for (let i = 0; i < 4; i++) q.frame(40, 16.7);
  assert.equal(q.level, 2);
  // on time for two windows: it tries a better level
  for (let i = 0; i < 16; i++) q.frame(10, 16.7);
  assert.equal(q.level, 1);
  // late again soon after: back down, and the next try waits twice as long
  for (let i = 0; i < 4; i++) q.frame(40, 16.7);
  assert.equal(q.level, 2);
  for (let i = 0; i < 16; i++) q.frame(10, 16.7);
  assert.equal(q.level, 2, 'still waiting');
  for (let i = 0; i < 16; i++) q.frame(10, 16.7);
  assert.equal(q.level, 1);
});

test('a frame many times over its budget steps quality down at once', () => {
  const q = new Quality(3, 8);
  q.frame(500, 16.7);
  assert.equal(q.level, 1);
  q.frame(500, 16.7);
  assert.equal(q.level, 2);
});

test('quality never goes below its lowest level, and a full one stays full on time', () => {
  const q = new Quality(3, 8);
  for (let i = 0; i < 200; i++) q.frame(100, 16.7);
  assert.equal(q.level, 3);
  assert.equal(BLUR[q.level]!.reach, 0, 'no streak at all');
  const full = new Quality(3, 8);
  for (let i = 0; i < 200; i++) full.frame(16, 16.7);
  assert.equal(full.level, 0);
});

/** A clock and animation frames the test steps by hand. */
function clock() {
  let t = 0;
  let queue: (() => void)[] = [];
  return {
    now: () => t,
    raf: (f: () => void) => void queue.push(f),
    /** The next animation frame: the screen's next refresh every `ms` (a draw that took longer misses refreshes). */
    frame(ms: number) {
      t = (Math.floor(t / ms + 1e-9) + 1) * ms;
      const q = queue;
      queue = [];
      q.forEach((f) => f());
    },
    spend(ms: number) {
      t += ms;
    },
  };
}

test('playing slow frames shows every one, stalls the sound, and plays on', async () => {
  const c = clock();
  const shown: (number | null)[] = [];
  const buffering: boolean[] = [];
  const sound: number[] = [];
  let hushed = 0;
  // frames 30 to 40 take 100 ms each to draw (motion blur), the others 5 ms
  await play({
    fps: 60,
    from: 0,
    frames: 90,
    sound: async (t) => (sound.push(t), null),
    hush: () => hushed++,
    draw: (n) => c.spend(n >= 30 && n <= 40 ? 100 : 5),
    shown: (n) => shown.push(n),
    buffering: (on) => buffering.push(on),
    live: () => shown.at(-1) !== null,
    now: c.now,
    raf: c.raf,
  });
  for (let i = 0; i < 2000 && shown.at(-1) !== null; i++) c.frame(1000 / 60);
  assert.equal(shown.at(-1), null, 'it reached the end');
  const frames = shown.slice(0, -1) as number[];
  assert.deepEqual(
    frames,
    Array.from({ length: 90 }, (_, i) => i),
    'every frame, in order',
  );
  assert.deepEqual(buffering, [true, false], 'one stall, then on');
  assert.equal(hushed, 1, 'the sound stopped for it');
  assert.equal(sound.length, 2, 'and started again from the frame shown');
  assert.ok(sound[1]! > 40 / 60 && sound[1]! < 60 / 60, `resumed at ${sound[1]}`);
});

test('the cache keeps the frames nearest the playhead, those ahead before those behind', () => {
  const c = new FrameCache<number>(10, 2);
  const key = {};
  let made = 0;
  const at = (t: number) => c.at(t, key, () => (made++, t));
  for (let t = 0; t < 10; t++) at(t);
  assert.equal(made, 10);
  at(5);
  assert.equal(made, 10, 'kept');
  c.near(5);
  at(10);
  // over the most: the farthest go, behind counting double (0, 1, 2 and 3 behind before 9 ahead), never the one asked
  assert.ok(c.count <= 8);
  assert.equal(c.has(3), false);
  assert.equal(c.has(0), false);
  assert.equal(c.has(10), true);
  assert.equal(c.has(9), true);
  c.clear();
  assert.equal(c.count, 0);
});

test('frames ahead are worked out in slices, and a new start drops the old one', () => {
  let t = 0;
  const later: (() => void)[] = [];
  const warmed: number[] = [];
  const p = prefetcher((n) => (warmed.push(n), (t += 2)), { ahead: 10, slice: 5, now: () => t, later: (f) => void later.push(f) });
  p.start(100);
  later.shift()!();
  assert.deepEqual(warmed, [100, 101, 102], 'one slice');
  p.start(200);
  while (later.length) later.shift()!();
  assert.deepEqual(warmed.slice(3), [200, 201, 202, 203, 204, 205, 206, 207, 208, 209], 'the old run gave up');
});
