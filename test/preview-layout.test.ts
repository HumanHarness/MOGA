import { test } from 'node:test';
import assert from 'node:assert/strict';
import { propertyFits, columnSizes } from '../studio/features/preview-layout.ts';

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
test('property rows reserve both the count and the diamond after tree indentation', () => {
  assert.ok(propertyFits(246, '水平位置 px', 'number', true, 0));
  assert.ok(propertyFits(220, 'opacity', 'number', true, 2));
  assert.ok(!propertyFits(175, 'opacity', 'number', true, 2));
  assert.ok(!propertyFits(140, 'X', 'number', true, 0));
  assert.ok(propertyFits(208, '填充', 'color', false, 0));
  assert.ok(propertyFits(185, '发光', 'boolean', false, 0));
  assert.ok(!propertyFits(340, '沿路径旋转角度', 'number', true, 0));
  assert.ok(!propertyFits(340, 'X', 'wide', true, 2));
  assert.ok(!propertyFits(216, '水平位置 px', 'number', true, 600));
});

test('a control with its diamond below the field fits the narrow tab, but long labels still wrap', () => {
  assert.equal(propertyFits(136, '风力', 'number', true, 2, true), true);
  assert.equal(propertyFits(136, '风力', 'number', true, 2), false);
  assert.equal(propertyFits(136, 'Wind strength', 'number', true, 2, true), false);
  assert.equal(propertyFits(106, '风力', 'number', true, 2, true), false);
});
