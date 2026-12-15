import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexSpans, readRange, initialRange } from '../studio/features/tab-range.ts';

test('a playhead window keeps long elements, includes both boundary frames, and excludes the element end', () => {
  const times = [
    { start: 0, end: 34 },
    { start: 0, end: 14 },
    { start: 18, end: 23 },
    { start: 14, end: 16 },
    { start: 15, end: 15 },
  ];
  const idx = indexSpans(times, (r) => r, { enabled: true, before: 1, after: 3 }, 30, 36);
  assert.deepEqual(idx.visible(idx.boundary(15)), [times[0], times[2], times[3]]);
  assert.equal(idx.boundary(15), idx.boundary(15.5));
  assert.deepEqual(idx.visible(idx.boundary(35)), []);
});
test('cuts belong to the incoming element, including the last displayable frame', () => {
  const items = [
    { start: 0, end: 1 },
    { start: 1, end: 3 },
  ];
  for (const fps of [24, 25, 30, 60]) {
    const idx = indexSpans(items, (r) => r, { enabled: true, before: 0, after: 0 }, fps, 3);
    const at = (t: number) => idx.visible(idx.boundary(t));
    assert.deepEqual(at(1 - 1 / fps), [items[0]]);
    assert.deepEqual(at(1), [items[1]]);
    assert.deepEqual(at(3), [items[1]]);
    assert.deepEqual(at(-2), [items[0]]);
  }
});
test('the tab preference starts disabled and invalid values recover independently', () => {
  assert.deepEqual(readRange(null), initialRange);
  assert.deepEqual(readRange('bad'), initialRange);
  assert.deepEqual(readRange('{"enabled":true,"before":-1,"after":5.03}'), { enabled: true, before: 0, after: 5 });
  assert.deepEqual(readRange('{"enabled":"yes","before":null,"after":0}'), { enabled: false, before: 2, after: 0 });
});
