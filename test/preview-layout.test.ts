import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_NUMBER_WIDTH, numberWidth } from '../studio/ui/number-width.ts';
import { propertyFits, columnSizes, trackContents, trackGroups } from '../studio/features/preview-layout.ts';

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

test('an animated track filters its own visible elements and keeps the way back after the last key is removed', () => {
  const track = { id: 'sky', label: '1', clips: [] };
  const items = [{ id: 'night' }, { id: 'orbit' }, { id: 'sun' }];
  const counts = new Map([
    ['orbit', 2],
    ['sun', 3],
    ['other', 10],
  ]);
  const group = { track, items };
  assert.deepEqual(trackContents(group, counts, true), { track, items: items.slice(1), total: 3, keys: 5, only: true });
  assert.deepEqual(trackContents({ track, items: items.slice(0, 2) }, counts, false), { track, items: items.slice(0, 2), total: 2, keys: 2, only: false });
  assert.deepEqual(trackContents(group, new Map(), true), { track, items, total: 3, keys: 0, only: false });
});

test('property rows reserve both the count and the diamond after tree indentation', () => {
  assert.ok(propertyFits(246, '水平位置 px', 'number', true, 0));
  assert.ok(propertyFits(250, 'opacity', 'number', true, 2));
  assert.ok(!propertyFits(220, 'opacity', 'number', true, 2));
  assert.ok(!propertyFits(175, 'opacity', 'number', true, 2));
  assert.ok(!propertyFits(140, 'X', 'number', true, 0));
  assert.ok(propertyFits(208, '填充', 'color', false, 0));
  assert.ok(propertyFits(185, '发光', 'boolean', false, 0));
  assert.ok(!propertyFits(340, '沿路径旋转角度', 'number', true, 0));
  assert.ok(!propertyFits(340, 'X', 'wide', true, 2));
  assert.ok(!propertyFits(216, '水平位置 px', 'number', true, 600));
});

test('preview numbers grow for the sign and fraction without taking the diamond slot', () => {
  assert.equal(numberWidth('0.00'), 64);
  assert.equal(numberWidth('12.00'), 64);
  assert.ok(numberWidth('12480.0') > 64);
  assert.ok(numberWidth('-12480.0') > numberWidth('12480.0'));
  assert.equal(numberWidth('-123456789.012'), MAX_NUMBER_WIDTH);
});
