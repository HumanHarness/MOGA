// The camera panel's zoom and pan: whole at 1×, cut to the panel's body when zoomed in, dragged with the pointer
// (mirrored or not), always covering the body, and zoomed about the pointer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dragPan, frame, readView, stepZoom, zoomAt, WHOLE } from '../studio/features/camera-view.ts';

const room = { width: 400, height: 400 };
const cam = { width: 640, height: 480 };
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);

test('at 1× the picture is whole at its own aspect, and nothing pans', () => {
  const f = frame(room, cam, WHOLE, false);
  assert.deepEqual(f.mask, { width: 400, height: 300 });
  assert.deepEqual(f.image, { x: 0, y: 0, width: 400, height: 300 });
  assert.equal(f.pannable, false);
  assert.deepEqual(dragPan(room, cam, WHOLE, 50, 50, false), { x: 0, y: 0 });
});

test('zoomed in, the picture is cut to the body where it is larger, and pans only there', () => {
  // 1.25× of 400×300 is 500×375: as wide as the body, still shorter, so it pans sideways only
  const f = frame(room, cam, { zoom: 1.25, pan: { x: 0, y: 0.3 } }, false);
  assert.deepEqual(f.mask, { width: 400, height: 375 });
  near(f.image.x, -50);
  assert.equal(f.pan.y, 0);
  assert.equal(f.pannable, true);
  const g = frame(room, cam, { zoom: 2, pan: { x: 0, y: 0 } }, false);
  assert.deepEqual(g.mask, room);
  assert.deepEqual([g.image.width, g.image.height], [800, 600]);
});

test('fill crops the picture to the body at 1× and pans across the crop; zoom adds to it', () => {
  const f = frame(room, cam, WHOLE, false, 'cover');
  assert.deepEqual(f.mask, room);
  near(f.image.width, 400 * (4 / 3));
  near(f.image.height, 400);
  assert.equal(f.pannable, true);
  const pan = dragPan(room, cam, WHOLE, 1000, 0, false, 'cover');
  near(frame(room, cam, { zoom: 1, pan }, false, 'cover').image.x, 0);
  const g = frame(room, cam, { zoom: 2, pan: { x: 0, y: 0 } }, false, 'cover');
  near(g.image.height, 800);
  // a body of the picture's own aspect has nothing to crop
  assert.equal(frame({ width: 400, height: 300 }, cam, WHOLE, false, 'cover').pannable, false);
});

test('a pan is kept inside the picture: the body is always covered', () => {
  for (const [mirror, fit] of [
    [false, 'contain'],
    [true, 'contain'],
    [true, 'cover'],
  ] as const) {
    const f = frame(room, cam, { zoom: 2, pan: { x: 9, y: -9 } }, mirror, fit);
    assert.ok(f.image.x <= 0 && f.image.x + f.image.width >= room.width, `x ${f.image.x}`);
    assert.ok(f.image.y <= 0 && f.image.y + f.image.height >= room.height, `y ${f.image.y}`);
    near(Math.abs(f.image.x), mirror ? 0 : 400);
    near(f.image.y, 0);
  }
});

test('a drag moves the picture with the pointer, mirrored or not', () => {
  const from = { zoom: 2, pan: { x: 0, y: 0 } };
  for (const mirror of [false, true]) {
    const before = frame(room, cam, from, mirror).image;
    const pan = dragPan(room, cam, from, 30, -20, mirror);
    const after = frame(room, cam, { zoom: 2, pan }, mirror).image;
    near(after.x - before.x, 30);
    near(after.y - before.y, -20);
  }
  // the same pan on screen runs the other way once mirrored: the same part of the camera's picture stays in view
  const pan = dragPan(room, cam, from, 30, 0, false);
  near(frame(room, cam, { zoom: 2, pan }, true).image.x - frame(room, cam, from, true).image.x, -30);
});

test('zooming about the pointer keeps the point under it in place', () => {
  const from = { zoom: 2, pan: { x: 0.1, y: -0.05 } };
  for (const mirror of [false, true]) {
    const at = { x: 120, y: 260 };
    const a = frame(room, cam, from, mirror).image;
    const to = zoomAt(room, cam, from, 3, mirror, at);
    const b = frame(room, cam, to, mirror).image;
    near((at.x - a.x) / a.width, (at.x - b.x) / b.width);
    near((at.y - a.y) / a.height, (at.y - b.y) / b.height);
  }
  assert.deepEqual(zoomAt(room, cam, from, 0.5, false).zoom, 1);
});

test('the zoom buttons step through their stops and stop at the ends', () => {
  assert.equal(stepZoom(1, 1), 1.5);
  assert.equal(stepZoom(1.7, 1), 2);
  assert.equal(stepZoom(1.7, -1), 1.5);
  assert.equal(stepZoom(4, 1), 4);
  assert.equal(stepZoom(1, -1), 1);
});

test('a saved view from elsewhere reads as the whole picture', () => {
  assert.deepEqual(readView(null), WHOLE);
  assert.deepEqual(readView({ zoom: 'x' }), WHOLE);
  assert.deepEqual(readView({ zoom: 9, pan: { x: 2, y: 'a' } }), { zoom: 4, pan: { x: 0.5, y: 0 } });
});
