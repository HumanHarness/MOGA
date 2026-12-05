// A baked stretch counts only for what it was baked from (core/bake-key.ts, runtime/baked.ts): the same document gives
// the same key on the stage page as in the bake, and any edit, another token or the other theme gives another.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../core/core.ts';
import { bakeKey } from '../core/bake-key.ts';
import type { Doc } from '../core/types.ts';

const doc = (x: number) =>
  ({
    version: 2,
    meta: { width: 320, height: 180, fps: 30, duration: 2 },
    elements: [{ id: 'a', type: 'shape', props: { x, y: 90, w: 40, h: 40, fill: '#f00' } }],
  }) as unknown as Doc;

test('the same document, tokens and theme give the same key; an edit or the other theme another', () => {
  const k = bakeKey(compile(doc(100), {}), 'light');
  assert.match(k, /^[0-9a-f]{16}$/);
  assert.equal(bakeKey(compile(JSON.parse(JSON.stringify(doc(100))), {}), 'light'), k);
  assert.notEqual(bakeKey(compile(doc(101), {}), 'light'), k);
  assert.notEqual(bakeKey(compile(doc(100), {}), 'dark'), k);
});
