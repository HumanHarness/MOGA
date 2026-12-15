import { test } from 'node:test';
import assert from 'node:assert/strict';
import { columnSizes, trackGroups } from '../studio/features/preview-layout.ts';

test('the split leaves space for content even in a short window', () => {
  assert.equal(columnSizes(800, 420, 0.25, true).top, 200);
  assert.equal(columnSizes(800, 180, 0.5, true).top, 400);
  assert.equal(columnSizes(800, 180, null, true).top, 180);
  for (const height of [0, 120, 290, 420, 800, 1300]) {
    const s = columnSizes(height, 410, 0.9, true);
    assert.ok(s.top + s.middleMin <= height + 0.001);
    assert.ok(s.top >= s.topMin);
  }
});
test('tracks keep their identity, numeric order and chronological children across a nearby filter', () => {
  const tracks = [
    { id: 'high', label: '3', clips: [] },
    { id: 'middle', label: '2', clips: [{ element: 'b' }, { element: 'a' }] },
    { id: 'low', label: '1', clips: [{ element: 'c' }] },
  ];
  const items = [
    { id: 'b', start: 4 },
    { id: 'a', start: 1 },
    { id: 'c', start: 0 },
  ];
  const full = trackGroups(tracks, items, false);
  assert.deepEqual(
    full.map((g) => g.track?.label),
    ['3', '2', '1'],
  );
  assert.deepEqual(
    full[1]!.items.map((i) => i.id),
    ['a', 'b'],
  );
  const near = trackGroups(tracks, items.slice(0, 1), true);
  assert.deepEqual(near, [{ track: tracks[1], items: [items[0]] }]);
  assert.deepEqual(trackGroups(null, items, false), [{ items }]);
});
