import { test } from 'node:test';
import assert from 'node:assert/strict';
import { columnSizes, readChoice, trackGroups, BOTTOM_SHARE } from '../studio/features/preview-layout.ts';

test('preview properties inherit the restored panel once, then keep the last explicit position even when hidden', () => {
  assert.equal(readChoice(null, true).enabled, false);
  assert.equal(readChoice(null, false).enabled, true);
  const saved = { enabled: false, position: 'bottom', bottom: 0.46 };
  for (const panel of [true, false]) assert.deepEqual(readChoice(JSON.stringify(saved), panel), saved);
  assert.deepEqual(readChoice('bad', false), { enabled: true, position: 'inline', bottom: BOTTOM_SHARE });
});

test('the middle absorbs resizing either edge and all three fit a short window', () => {
  const size = (top: number, bottom: number) => columnSizes(800, 420, top, bottom, true, true);
  assert.equal(size(0.25, 0.35).bottom, size(0.4, 0.35).bottom);
  assert.equal(size(0.25, 0.35).top, size(0.25, 0.48).top);
  for (const height of [0, 120, 290, 420, 800, 1300]) {
    const s = columnSizes(height, 410, 0.9, 0.8, true, true);
    assert.ok(s.top + s.middleMin + s.bottom <= height + 0.001);
    assert.ok(s.top >= s.topMin && s.bottom >= s.bottomMin);
  }
  assert.equal(columnSizes(800, 200, 0.5, 0.4, false, true).bottom, 0);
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
