// Scale in the value panel (core/scale-lock.ts): percentages per axis, and what an edit writes, locked or not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { percentOf, scaleEdit } from '../core/scale-lock.ts';

test('an axis shows scale times its stretch; locked edits scale, unlocked the stretch', () => {
  const s = { scale: 2, scaleX: 1.5, scaleY: 1, scaleZ: 1 };
  assert.deepEqual([percentOf(s, 'x'), percentOf(s, 'y'), percentOf(s, 'z')], [300, 200, 200]);
  // locked: X to 150% takes scale to 1, so Y goes to 100% with it and the stretch stays
  assert.deepEqual(scaleEdit(s, 'x', 150, true), { attr: 'scale', value: 1 });
  assert.deepEqual(scaleEdit(s, 'y', 50, true), { attr: 'scale', value: 0.5 });
  // unlocked: only that axis's stretch
  assert.deepEqual(scaleEdit(s, 'y', 100, false), {
    attr: 'scaleY',
    value: 0.5,
  });
  assert.deepEqual(scaleEdit(s, 'z', 400, false), { attr: 'scaleZ', value: 2 });
  // nothing to keep in proportion with
  assert.equal(scaleEdit({ ...s, scaleX: 0 }, 'x', 100, true), null);
  assert.equal(scaleEdit({ ...s, scale: 0 }, 'y', 100, false), null);
});
