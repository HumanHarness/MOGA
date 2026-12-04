// What a circled region holds (runtime/region.ts): only what lies wholly inside the box or the lasso drawn.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onFrame, outlineBox, within, type Outline } from '../runtime/region.ts';

const frame = { x: 0, y: 0, w: 1920, h: 1080 };

test('a box holds what lies wholly inside it, not what only touches it', () => {
  const r = { x: 100, y: 100, w: 400, h: 300 };
  assert.equal(within({ x: 150, y: 150, w: 100, h: 100 }, r), true);
  assert.equal(within({ x: 100, y: 100, w: 400, h: 300 }, r), true);
  assert.equal(within({ x: 450, y: 150, w: 100, h: 100 }, r), false);
  // a background that fills the frame is not in a box drawn on part of it
  assert.equal(within(frame, r), false);
  // only a box around the whole frame takes it
  assert.equal(within(frame, frame), true);
});

test('what of an element is off the frame does not count against it', () => {
  assert.deepEqual(onFrame({ x: -50, y: 900, w: 200, h: 400 }, 1920, 1080), { x: 0, y: 900, w: 150, h: 180 });
  assert.equal(onFrame({ x: 2000, y: 0, w: 100, h: 100 }, 1920, 1080), null);
});

test('a lasso holds what lies wholly inside its outline', () => {
  // an L: a tall arm on the left and a long foot at the bottom
  const L: Outline = [
    [0, 0],
    [100, 0],
    [100, 200],
    [300, 200],
    [300, 300],
    [0, 300],
  ];
  const r = outlineBox(L);
  assert.deepEqual(r, { x: 0, y: 0, w: 300, h: 300 });
  assert.equal(within({ x: 20, y: 20, w: 60, h: 160 }, r, L), true);
  assert.equal(within({ x: 150, y: 220, w: 100, h: 60 }, r, L), true);
  // in the box around the lasso, but in the corner the L leaves out
  assert.equal(within({ x: 150, y: 50, w: 100, h: 100 }, r, L), false);
  // every corner inside, but the L's inner corner bites into it
  assert.equal(within({ x: 50, y: 150, w: 200, h: 100 }, r, L), false);
});

test('a lasso drawn over itself leaves its crossed part out', () => {
  // a bow tie: two triangles meeting at the middle
  const bow: Outline = [
    [0, 0],
    [200, 200],
    [200, 0],
    [0, 200],
  ];
  const r = outlineBox(bow);
  assert.equal(within({ x: 5, y: 80, w: 20, h: 40 }, r, bow), true);
  assert.equal(within({ x: 90, y: 20, w: 20, h: 20 }, r, bow), false);
});
