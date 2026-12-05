// A progress indicator's line glides to each value it is given instead of jumping (studio/ui/progress-follow.ts): it
// moves only forward, never past the value, the same whatever the frame rate, and starts over only on a real reset.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { follow, RESET, type Follow } from '../studio/ui/progress-follow.ts';

/** The shown values, one per frame of `ms`, over `frames` frames toward each target in turn. */
function run(targets: number[], frames: number, ms = 1000 / 60, from: Follow = { x: 0, v: 0 }) {
  const xs: number[] = [];
  let s = from;
  for (const to of targets)
    for (let i = 0; i < frames; i++) {
      s = follow(s, to, ms);
      xs.push(s.x);
    }
  return xs;
}

test('a step glides there over several frames, never past it', () => {
  const xs = run([0.62], 30);
  assert.ok(xs[0] < 0.1, `first frame jumped to ${xs[0]}`);
  assert.ok(xs.every((x) => x <= 0.62));
  assert.ok(Math.abs(xs.at(-1)! - 0.62) < 0.005, `settled at ${xs.at(-1)}`);
  // no frame moves more than a fifth of the step
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] < 0.62 / 5, `frame ${i} moved ${xs[i] - xs[i - 1]}`);
});

test('steps arriving one after another make one forward motion', () => {
  const xs = run([0.1, 0.2, 0.35, 0.5, 0.8, 1], 15);
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] >= xs[i - 1], `went back at frame ${i}`);
  assert.ok(xs.at(-1)! > 0.97);
});

test('the path does not depend on the frame rate', () => {
  const at60 = run([0.5], 60, 1000 / 60).at(-1)!;
  const at120 = run([0.5], 120, 1000 / 120).at(-1)!;
  const at30 = run([0.5], 30, 1000 / 30).at(-1)!;
  assert.ok(Math.abs(at60 - at120) < 1e-9 && Math.abs(at60 - at30) < 1e-9);
  const half = run([0.5], 15, 1000 / 60).at(-1)!;
  assert.ok(Math.abs(half - run([0.5], 30, 1000 / 120).at(-1)!) < 1e-9);
});

test('a small fall is waited out; a fall to 0 or a big one starts over', () => {
  const at = { x: 0.6, v: 0 };
  assert.deepEqual(follow(at, 0.55, 16), { x: 0.6, v: 0 });
  assert.deepEqual(follow(at, 0, 16), { x: 0, v: 0 });
  assert.deepEqual(follow(at, 0.6 - RESET - 0.01, 16), {
    x: 0.6 - RESET - 0.01,
    v: 0,
  });
});

test('a long pause (a hidden tab) is taken as one short frame', () => {
  const s = follow({ x: 0, v: 0 }, 1, 5000);
  assert.ok(s.x > 0 && s.x < 0.8, `moved to ${s.x}`);
});
