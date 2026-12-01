// A pointer drawn over a screen recording follows a path of stops, smoothed like a screen recorder's cursor.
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
