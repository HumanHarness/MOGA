// What a circled region picks (runtime/region.ts): what it touches, as in Figma, but not what covers all of it (a
// background filling the frame), unless the region holds that whole too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onFrame, outlineBox, picks, regionOf, within, type Outline } from '../runtime/region.ts';

const frame = { x: 0, y: 0, w: 1920, h: 1080 };

test('a box picks what it touches, not a background that covers it', () => {
  const r = { x: 100, y: 100, w: 400, h: 300 };
  assert.equal(picks({ x: 150, y: 150, w: 100, h: 100 }, r), true);
  // half in: touched, picked
  assert.equal(picks({ x: 450, y: 150, w: 100, h: 100 }, r), true);
  assert.equal(picks({ x: 600, y: 150, w: 100, h: 100 }, r), false);
  // a background that fills the frame covers a box drawn on part of it
  assert.equal(picks(frame, r), false);
  // a big card the box was drawn inside is left alone too
  assert.equal(picks({ x: 50, y: 50, w: 600, h: 500 }, r), false);
  // a box around the whole frame takes the background
  assert.equal(picks(frame, frame), true);
  // what reaches past one edge of the region does not cover it
  assert.equal(picks({ x: 0, y: 0, w: 1920, h: 200 }, r), true);
});

test('an element the drag began on is picked only whole, as Figma leaves a frame the drag starts inside', () => {
  // a box dragged from (100, 100) to (500, 400)
  const r = { x: 100, y: 100, w: 400, h: 300 };
  const box: Outline = [
    [100, 100],
    [500, 100],
    [500, 400],
    [100, 400],
  ];
  // a large picture behind where it began, reaching only part way across: left alone
  assert.equal(picks({ x: 0, y: 0, w: 300, h: 1080 }, r, box), false);
  // the same picture, the drag begun beside it: touched, picked
  const fromRight: Outline = [
    [500, 100],
    [100, 100],
    [100, 400],
    [500, 400],
  ];
  assert.equal(picks({ x: 0, y: 0, w: 300, h: 1080 }, r, fromRight), true);
  // a small element the drag began on and went around: picked
  assert.equal(picks({ x: 100, y: 100, w: 50, h: 50 }, r, box), true);
});

test('what of an element is off the frame does not count', () => {
  assert.deepEqual(onFrame({ x: -50, y: 900, w: 200, h: 400 }, 1920, 1080), { x: 0, y: 900, w: 150, h: 180 });
  assert.equal(onFrame({ x: 2000, y: 0, w: 100, h: 100 }, 1920, 1080), null);
});

test('a lasso picks what its outline touches', () => {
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
  assert.equal(picks({ x: 20, y: 20, w: 60, h: 160 }, r, L), true);
  // half over the inner edge of the arm
  assert.equal(picks({ x: 80, y: 50, w: 60, h: 60 }, r, L), true);
  // in the box around the lasso, but in the corner the L leaves out
  assert.equal(picks({ x: 150, y: 50, w: 100, h: 100 }, r, L), false);
  // the L reaches into a box that holds none of its corners
  assert.equal(picks({ x: 90, y: 190, w: 20, h: 20 }, r, L), true);
  // a background under the whole lasso
  assert.equal(picks(frame, r, L), false);
});

test('within: wholly inside a lasso drawn over itself', () => {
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

test('a region that picks nothing is about the code layer it lies on, said apart from what is picked', () => {
  const page = { element: 'scene', scene: 'film', box: frame };
  const title = { element: 'title', scene: 'film', box: { x: 100, y: 100, w: 300, h: 80 } };
  const on = { codeLayers: ['scene'], locked: [] };
  const free = { x: 900, y: 500, w: 200, h: 200 };
  const got = regionOf([[page, title]], free, null, on);
  assert.deepEqual([got.layers, got.codeLayers, got.scene], [[], ['scene'], 'film']);
  // an element in the region is what it is about, not the page under it
  const over = regionOf([[page, title]], { x: 90, y: 90, w: 400, h: 200 }, null, on);
  assert.deepEqual([over.layers, over.codeLayers], [['title'], undefined]);
  // a background that is no code layer, a page beside the region and a locked page are not named
  assert.equal(regionOf([[page]], free, null, { codeLayers: [], locked: [] }).codeLayers, undefined);
  assert.equal(regionOf([[{ ...page, box: { x: 0, y: 0, w: 300, h: 300 } }]], free, null, on).codeLayers, undefined);
  assert.equal(regionOf([[page]], free, null, { ...on, locked: ['scene'] }).codeLayers, undefined);
  // over a stretch, an element that passes through on any frame of it is what it is about
  const passing = regionOf([[page], [page, { ...title, box: free }]], free, null, on);
  assert.deepEqual([passing.layers, passing.codeLayers], [['title'], undefined]);
});
