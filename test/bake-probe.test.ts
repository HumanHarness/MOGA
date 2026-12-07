// The probe's rule for heavy seconds (studio/features/bake-probe.ts): a frame a second slower than the lightest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HEAVY_MS, heavySeconds } from '../studio/features/bake-probe.ts';

test('only a frame more than HEAVY_MS over the lightest makes its second heavy', () => {
  // moga-promo on a MacBook Air M3: up to ~800 ms in the probe still played at 54–60 fps live
  const promo = { 11: 269, 12: 766, 13: 34, 14: 12, 47: 425, 79: 520, 89: 17 };
  assert.deepEqual(heavySeconds(promo), []);
  assert.deepEqual(heavySeconds({ 0: 10, 1: 10 + HEAVY_MS, 2: 11 + HEAVY_MS, 3: 2000 }), [2, 3]);
});

test('the lightest frame of earlier batches is the base', () => {
  assert.deepEqual(heavySeconds({ 8: 900, 9: 1200 }), []);
  assert.deepEqual(heavySeconds({ 8: 900, 9: 1200 }, 10), [9]);
});

test('no probe (no moga-capture here) marks nothing', () => {
  assert.deepEqual(heavySeconds(null), []);
  assert.deepEqual(heavySeconds({}), []);
});
