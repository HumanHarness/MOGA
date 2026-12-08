// What is near a pick on the frame (core/near.ts): the selection toolbar's nearby row and elements_at's near.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { around, gap, groundsLast, nearest, nearestOver } from '../core/near.ts';

const frame = { w: 1920, h: 1080 };
const box = (x: number, y: number, w = 100, h = 100) => ({ x, y, w, h });

test('the gap is edge to edge: 0 when boxes touch or overlap, straight across or to the nearest corner', () => {
  assert.equal(gap(box(0, 0), box(50, 50)), 0);
  assert.equal(gap(box(0, 0), box(100, 0)), 0);
  assert.equal(gap(box(0, 0), box(130, 0)), 30);
  assert.equal(gap(box(0, 0), box(130, 140)), 50);
  assert.deepEqual(around([box(0, 0), box(200, 300)]), {
    x: 0,
    y: 0,
    w: 300,
    h: 400,
  });
});

test('nearest ranks the others by their gap to the picked ones, the ground after them all, leaves out the picked, and stops at max', () => {
  const drawn = [
    { element: 'bg', box: box(0, 0, 1920, 1080) },
    { element: 'title', box: box(100, 100, 400, 80) },
    { element: 'far', box: box(1500, 900) },
    { element: 'sub', box: box(100, 200, 400, 40) },
    { element: 'over', box: box(150, 120, 50, 20) },
    { element: 'logo', box: box(560, 100, 80, 80) },
  ];
  const r = nearest(drawn, ['title'], frame);
  assert.deepEqual(
    r.map((n) => [n.element, n.gap]),
    [
      ['over', 0],
      ['sub', 20],
      ['logo', 60],
      ['far', Math.round(Math.hypot(1500 - 500, 900 - 180))],
      // the ground overlaps everything: listed, after every other element
      ['bg', 0],
    ],
  );
  assert.deepEqual(
    nearest(drawn, ['title'], frame, 2).map((n) => n.element),
    ['over', 'sub'],
  );
  // two picked: measured from the box around both
  assert.equal(nearest(drawn, ['title', 'logo'], frame)[0]!.element, 'over');
  // nothing picked on this frame: nothing is near it
  assert.deepEqual(nearest(drawn, ['gone'], frame), []);
});

test('under a point, what covers the whole frame comes after what is drawn there', () => {
  const under = [
    { layer: 'grain', box: box(0, 0, 1920, 1080) },
    { layer: 'cta', box: box(800, 500, 300, 100) },
    { layer: 'panel', box: box(400, 300, 1000, 400) },
  ];
  assert.deepEqual(
    groundsLast(under, frame).map((u) => u.layer),
    ['cta', 'panel', 'grain'],
  );
});

test("over a note's stretch, each element counts by its smallest gap on any frame, its box from the first frame it is drawn on", () => {
  const start = [
    { element: 'title', box: box(100, 100, 400, 80) },
    { element: 'logo', box: box(900, 100) },
    { element: 'bg', box: box(0, 0, 1920, 1080) },
  ];
  // later in the stretch the logo slides in beside the title, and a badge appears next to it
  const later = [
    { element: 'title', box: box(100, 100, 400, 80) },
    { element: 'logo', box: box(520, 100) },
    { element: 'badge', box: box(100, 220, 50, 50) },
    { element: 'bg', box: box(0, 0, 1920, 1080) },
  ];
  const r = nearestOver([start, later], ['title'], frame);
  assert.deepEqual(
    r.map((n) => [n.element, n.gap, n.frame]),
    [
      ['logo', 20, 0],
      ['badge', 40, 1],
      ['bg', 0, 0],
    ],
  );
  // the box shown is where the logo was at the note's start
  assert.deepEqual(r[0]!.box, box(900, 100));
  // one frame is that frame's nearest
  assert.deepEqual(
    nearestOver([start], ['title'], frame).map((n) => n.element),
    nearest(start, ['title'], frame).map((n) => n.element),
  );
  assert.deepEqual(
    nearestOver([start, later], ['title'], frame, 1).map((n) => n.element),
    ['logo'],
  );
});
