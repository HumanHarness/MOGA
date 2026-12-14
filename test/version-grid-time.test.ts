import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridSpan, localTime } from '../studio/features/version-grid-time.ts';

test('seconds run to the longest version, independent playback to the chosen end', () => {
  const lengths = [3, 9, Infinity, 5];
  assert.deepEqual(gridSpan(lengths, [2, 4], 'time', 0), { starts: [0, 0, 0, 0], anchor: 0, duration: 9 });
  assert.equal(gridSpan(lengths, [], 'solo', 0).duration, 3);
  assert.equal(gridSpan(lengths, [], 'solo', 3).duration, 5);
  assert.equal(gridSpan([Infinity, Infinity], [], 'time', 0).duration, 0);
});

test('marks align at original speed and leave room for both the earliest start and the latest end', () => {
  const lengths = [3, 8, 6];
  const marks = [1, 2, 5];
  const { starts, duration, anchor } = gridSpan(lengths, marks, 'event', 2);
  assert.deepEqual(starts, [4, 3, 0]);
  assert.equal(duration, 11);
  const at = (t: number) => lengths.map((length, i) => localTime('event', t, starts[i]!, length, duration));
  assert.deepEqual(at(0), [-4, -3, 0]);
  assert.deepEqual(at(anchor), marks);
  assert.deepEqual(at(anchor + 0.5), [1.5, 2.5, 5.5]);
  assert.deepEqual(at(duration), [7, 8, 11]);
});

test('only progress scales the local clocks, with no division by zero while stages load', () => {
  assert.equal(localTime('progress', 2, 0, 6, 8), 1.5);
  assert.equal(localTime('time', 2, 0, 6, 8), 2);
  assert.equal(localTime('progress', 0, 0, Infinity, 0), 0);
});
