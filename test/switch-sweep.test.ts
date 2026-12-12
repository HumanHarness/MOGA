// A drag down a switch column on the timeline panel (studio/features/switch-sweep.ts): the layer rows it passes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sweptRows, type Slot } from '../studio/features/switch-sweep.ts';

// a (32), its two keyframe rows (28 each), b (32), c (32)
const slots: Slot[] = [
  { id: 'a', h: 32 },
  { id: null, h: 28 },
  { id: null, h: 28 },
  { id: 'b', h: 32 },
  { id: 'c', h: 32 },
];

test('down from a row: every layer row passed, its keyframe rows skipped', () => {
  assert.deepEqual(sweptRows(slots, 'a', 0), ['a']);
  assert.deepEqual(sweptRows(slots, 'a', 30), ['a']);
  assert.deepEqual(sweptRows(slots, 'a', 75), ['a', 'b']);
  assert.deepEqual(sweptRows(slots, 'a', 500), ['a', 'b', 'c']);
});

test('up from a row, and past the top', () => {
  assert.deepEqual(sweptRows(slots, 'c', -40), ['b', 'c']);
  assert.deepEqual(sweptRows(slots, 'c', -500), ['a', 'b', 'c']);
  assert.deepEqual(sweptRows(slots, 'x', 10), []);
});
