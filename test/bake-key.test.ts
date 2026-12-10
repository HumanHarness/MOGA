// A baked frame counts only for what it was baked from (core/bake-key.ts, runtime/baked.ts): the same document gives
// the same keys on the stage page as in the bake; an edit gives new keys to the frames it shows on and no others, and
// the other theme gives every frame another.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../core/core.ts';
import { bakeFrameKeyer, bakeSegmentKeyer, bakeSeconds } from '../core/bake-key.ts';
import type { Doc } from '../core/types.ts';

const doc = (x: number) =>
  ({
    version: 2,
    meta: { width: 320, height: 180, fps: 30, duration: 2 },
    elements: [
      { id: 'a', type: 'shape', start: 0, end: 1, props: { x: 100, y: 90, w: 40, h: 40, fill: '#f00' } },
      { id: 'shot', type: 'composition', start: 1, end: 2, elements: [{ id: 'b', type: 'shape', props: { x, y: 90, w: 40, h: 40, fill: '#00f' } }] },
    ],
  }) as unknown as Doc;
const keys = (d: Doc, theme = 'light') => Array.from({ length: 60 }, (_, n) => bakeFrameKeyer(compile(d, {}), theme)(n));

test('the same document gives the same keys; an edit changes the frames it shows on; the other theme all', () => {
  const k = keys(doc(100));
  assert.ok(k.every((x) => /^[0-9a-f]{16}$/.test(x)));
  assert.deepEqual(keys(JSON.parse(JSON.stringify(doc(100)))), k);
  const edited = keys(doc(101));
  const changed = edited.flatMap((x, n) => (x === k[n] ? [] : [n]));
  assert.equal(changed[0], 30);
  assert.equal(changed.length, 30);
  assert.ok(keys(doc(100), 'dark').every((x, n) => x !== k[n]));
});

test('a baked second is named by its frames: an edit re-bakes only the seconds it touched', () => {
  const seg = (d: Doc) => Array.from({ length: bakeSeconds(compile(d, {})) }, (_, s) => bakeSegmentKeyer(compile(d, {}), 'light')(s));
  const a = seg(doc(100));
  assert.equal(a.length, 2);
  assert.notEqual(a[0], a[1]);
  const b = seg(doc(101));
  assert.equal(b[0], a[0]);
  assert.notEqual(b[1], a[1]);
});

test("editing a shape's anchor stop retains the baked seconds before it moves and after the shape leaves", () => {
  const segments = (x: number) => {
    const d: Doc = {
      version: 2,
      meta: { width: 64, height: 48, fps: 4, duration: 4 },
      elements: [
        {
          id: 'card',
          type: 'shape',
          start: 1,
          end: 3,
          props: { w: 32, h: 24, rotate: 45 },
          anim: [{ prop: 'anchorX', at: 1, from: 16, to: x, ease: 'linear', dur: 0.5 }],
        },
      ],
    };
    const key = bakeSegmentKeyer(compile(d, {}), 'light');
    return [0, 1, 2, 3].map(key);
  };
  const before = segments(4);
  assert.deepEqual(
    segments(8).flatMap((key, second) => (key === before[second] ? [] : [second])),
    [2],
  );
});

test('a second baked with less motion blur or at half size has a name of its own; full keeps the old name', () => {
  const c = compile(doc(100), {});
  const [full, fast, off] = ['full', 'fast', 'off'].map((m) => bakeSegmentKeyer(c, 'light', m)(0));
  assert.equal(full, bakeSegmentKeyer(c, 'light')(0));
  const half = bakeSegmentKeyer(c, 'light', 'full', 0.5)(0);
  assert.equal(new Set([full, fast, off, half]).size, 4);
});

test('a preview shown smaller bakes at the next size up from it, half halving that; never a size the stage would not know', async () => {
  const { bakeScaleFor, bakeScaleOf, previewScaleOf } = await import('../core/bake-scale.ts');
  assert.equal(bakeScaleFor(1.4), 1);
  assert.equal(bakeScaleFor(1), 1);
  assert.equal(bakeScaleFor(0.71), 0.75);
  assert.equal(bakeScaleFor(0.71 * 0.5), 0.375);
  assert.equal(bakeScaleFor(0.05), 0.0625);
  assert.equal(bakeScaleOf(0.75), 0.75);
  assert.equal(bakeScaleOf(0.6), 1);
  for (const s of [1, 0.5, 0.25, 0.125, 0.0625]) assert.equal(previewScaleOf(s), s);
  for (const s of [undefined, -1, 0, 0.75, '0.5', Infinity]) assert.equal(previewScaleOf(s), 1);
});
