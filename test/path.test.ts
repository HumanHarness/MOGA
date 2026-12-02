// A pointer drawn over a screen recording follows a path of stops: it rests at each, then glides to the next slow, fast, slow.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathAt } from '../core/core.ts';

test('a pointer path arrives at every stop on time and moves smoothly between them', () => {
  const path = [
    { at: 0, x: 100, y: 100 },
    { at: 1.5, x: 1500, y: 800 },
    { at: 2.2, x: 1400, y: 760 },
    { at: 4, x: 300, y: 200 },
  ];
  for (const p of path.slice(1)) {
    const q = pathAt(path, p.at);
    assert.ok(Math.hypot(q.x - p.x, q.y - p.y) < 6, `at ${p.at}s the pointer is at ${q.x},${q.y}, not ${p.x},${p.y}`);
  }
  // no jumps: frame to frame (30 fps) it never moves more than a sixth of the longest leg
  let prev = pathAt(path, 0);
  for (let f = 1; f <= 150; f++) {
    const q = pathAt(path, f / 30);
    assert.ok(Math.hypot(q.x - prev.x, q.y - prev.y) < 1650 / 6, `jump at frame ${f}`);
    prev = q;
  }
  // it holds still at a stop until it has to leave for the next
  const a = pathAt(path, 2.4),
    b = pathAt(path, 2.9);
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 2);
});

test('a pointer sets off slowly, is fastest midway and slows into the stop, like a hand on a mouse', () => {
  const path = [
    { at: 0, x: 0, y: 0 },
    { at: 3, x: 1200, y: 0 },
  ];
  // it waits where it is until the move begins
  assert.equal(pathAt(path, 2).x, 0);
  const speed = (t: number) => (pathAt(path, t + 1 / 120).x - pathAt(path, t - 1 / 120).x) * 60;
  const moving: number[] = [];
  for (let t = 2; t <= 3; t += 1 / 60) moving.push(speed(t));
  const peak = Math.max(...moving);
  const first = moving.findIndex((v) => v > 1);
  const last = moving.length - 1 - [...moving].reverse().findIndex((v) => v > 1);
  const mid = moving.indexOf(peak);
  assert.ok(mid > first + 5 && mid < last - 5, 'fastest in the middle of the move');
  assert.ok(moving[first + 2] < peak / 4, 'it eases out of rest');
  assert.ok(moving[last - 2] < peak / 4, 'it eases into the stop');
  assert.equal(pathAt(path, 3).x, 1200);
});
