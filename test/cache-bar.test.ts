// The timeline's cache bar: frames with their own file are on disk, frames the preview holds are in memory, the second
// baking now is baking; after an edit what was drawn before stays, stale, until it is drawn again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cacheBar, cacheStretches, cut, type BakeView } from '../studio/features/cache-bar.ts';

const view = (o: Partial<BakeView>): BakeView => ({
  key: 'teaser|light|a',
  checking: false,
  baked: new Set(),
  baking: null,
  ...o,
});
const part = (second: number, files: (string | null)[], missing: Record<number, string> = {}) => ({
  second,
  segment: `s${second}`,
  fps: 2,
  width: 1,
  height: 1,
  files,
  missing,
});

test('frames with a file are on disk, frames held in memory are ram, joined where they meet', () => {
  const v = view({ frameParts: [part(1, ['a', null]), part(0, ['b', 'c'])], ram: new Set(['m']) });
  assert.deepEqual(cacheStretches(v, 'teaser'), [{ from: 0, to: 1.5, state: 'disk' }]);
  const held = view({ frameParts: [part(0, ['b', null], { 1: 'm' })], ram: new Set(['m']) });
  assert.deepEqual(cacheStretches(held, 'teaser'), [
    { from: 0, to: 0.5, state: 'disk' },
    { from: 0.5, to: 1, state: 'ram' },
  ]);
});

test('seconds without frame parts, and the second baking now', () => {
  const v = view({ baked: new Set([2, 0, 1]), baking: 4 });
  assert.deepEqual(cacheStretches(v, 'teaser'), [
    { from: 0, to: 3, state: 'disk' },
    { from: 4, to: 5, state: 'baking' },
  ]);
  assert.deepEqual(cacheStretches(v, 'other'), []);
  assert.deepEqual(cacheStretches({ ...v, checking: true }, 'teaser'), []);
});

test('after an edit the old stretches are stale until baked again', () => {
  const memory = { key: '', last: [], stale: [] };
  cacheBar(view({ baked: new Set([0, 1, 2]) }), 'teaser', memory);
  // the edit: a new key, still checking
  assert.deepEqual(cacheBar(view({ key: 'teaser|light|b', checking: true }), 'teaser', memory), [{ from: 0, to: 3, state: 'stale' }]);
  // second 1 baked again: the rest stays stale
  assert.deepEqual(cacheBar(view({ key: 'teaser|light|b', baked: new Set([1]) }), 'teaser', memory), [
    { from: 0, to: 1, state: 'stale' },
    { from: 1, to: 2, state: 'disk' },
    { from: 2, to: 3, state: 'stale' },
  ]);
  // another composition: nothing carried over
  assert.deepEqual(cacheBar(view({ key: 'intro|light|a', checking: true }), 'intro', memory), []);
});

test('cut takes out what another list covers', () => {
  assert.deepEqual(cut([{ from: 0, to: 4, state: 'stale' }], [{ from: 1, to: 2, state: 'disk' }]), [
    { from: 0, to: 1, state: 'stale' },
    { from: 2, to: 4, state: 'stale' },
  ]);
});
