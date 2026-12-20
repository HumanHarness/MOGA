// The preview's canvas: which wheel zooms, which moves it, which is left to time (wheel-scrub.ts), and where the frame
// and the part of it the stage draws are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frame, isMoved, KEEP, MAX_ZOOM, MIN_ZOOM, panBy, previewWheel, stepZoom, zoomAt, WHOLE } from '../studio/features/preview-view.ts';

const wheel = (x: number, y: number, mode: 'points' | 'lines' = 'points', mods: Record<string, boolean> = {}) => ({
  delta: { x, y },
  deltaMode: mode,
  modifiers: { shift: false, alt: false, ...mods },
});

test('Ctrl or ⌘ with a wheel or two fingers zooms, in toward the fingers moving up', () => {
  const pinch = previewWheel(wheel(0, -10, 'points', { control: true }));
  assert.ok(pinch && 'zoom' in pinch && pinch.zoom > 1);
  const notch = previewWheel(wheel(0, 3, 'lines', { platform: true }));
  assert.ok(notch && 'zoom' in notch && notch.zoom < 1);
  // a mouse notch is about 1.2×
  const one = previewWheel(wheel(0, -3, 'lines', { control: true })) as { zoom: number };
  assert.ok(one.zoom > 1.15 && one.zoom < 1.25);
});

test('a wheel scrolls the canvas as a page: up and down, Shift across, two fingers the way they move', () => {
  // a mouse notch down moves the canvas up by its lines
  assert.deepEqual(previewWheel(wheel(0, 3, 'lines')), { pan: { x: -0, y: -48 } });
  // Shift + wheel goes across, whether the system turned it sideways already or not
  assert.deepEqual(previewWheel(wheel(0, 3, 'lines', { shift: true })), { pan: { x: -48, y: -0 } });
  assert.deepEqual(previewWheel(wheel(3, 0, 'lines', { shift: true })), { pan: { x: -48, y: -0 } });
  assert.deepEqual(previewWheel(wheel(30, -12)), { pan: { x: -30, y: 12 } });
});

test('Alt + wheel is left to time, and a wheel that moves nothing does nothing', () => {
  assert.equal(previewWheel(wheel(0, 3, 'lines', { alt: true })), null);
  assert.equal(previewWheel(wheel(0, 0)), null);
});

const body = { width: 1000, height: 700 };
const film = { width: 1920, height: 1080 };
// the film point under a body point
const under = (v: Parameters<typeof frame>[2], at: { x: number; y: number }) => {
  const f = frame(body, film, v);
  return [(at.x - f.image.x) / f.image.width, (at.y - f.image.y) / f.image.height];
};
const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]!) < 1e-9);
const round = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 1e6) / 1e6 + 0]));

test('unmoved at 1× the frame fits the body, centred across and level with its top, and the stage draws all of it', () => {
  const f = frame(body, film, WHOLE);
  assert.deepEqual(round(f.image), { x: 0, y: 0, width: 1000, height: 562.5 });
  assert.deepEqual(f.mask, { left: 0, top: 0, width: 1000, height: 563 });
  assert.deepEqual(round(f.stage), { x: 0, y: 0, width: 1000, height: 562.5 });
  assert.equal(isMoved(f.view), false);
  const tall = frame({ width: 1000, height: 300 }, film, WHOLE);
  assert.ok(Math.abs(tall.image.x - (1000 - tall.image.width) / 2) < 1e-9);
});

test('the canvas moves freely at any zoom, the frame with it', () => {
  const v = panBy(body, film, WHOLE, 40, -30);
  assert.deepEqual({ zoom: v.zoom, ...round(v.pan) }, { zoom: 1, x: 40, y: -30 });
  assert.ok(isMoved(v));
  const f = frame(body, film, v);
  assert.deepEqual(round({ x: f.image.x, y: f.image.y }), { x: 40, y: -30 });
  // the stage draws only what is inside the body, told where the whole frame is in it
  assert.deepEqual(f.mask, { left: 40, top: 0, width: 960, height: 533 });
  assert.deepEqual(round({ x: f.stage.x, y: f.stage.y }), { x: 0, y: -30 });
});

test('however far it moves, part of the frame stays inside the body', () => {
  for (const zoom of [MIN_ZOOM, 0.5, 1, 4, MAX_ZOOM])
    for (const d of [-1e6, 1e6]) {
      const f = frame(body, film, panBy(body, film, { zoom, pan: { x: 0, y: 0 } }, d, d));
      const keep = Math.min(KEEP, f.image.width);
      assert.ok(f.image.x + f.image.width >= keep - 1e-9 && f.image.x <= body.width - keep + 1e-9, `${zoom}× ${d}: x ${f.image.x}`);
      assert.ok(f.mask.width > 0 && f.mask.height > 0);
    }
});

test('a zoom about the pointer keeps the film point under it, in and out', () => {
  for (const at of [
    { x: 700, y: 200 },
    { x: 300, y: 500 },
    { x: 20, y: 540 },
  ]) {
    let v = WHOLE;
    for (const z of [1.2, 3, 8, 2, 0.5, 0.1, 1]) {
      const before = under(v, at);
      v = zoomAt(body, film, v, z, at);
      assert.equal(v.zoom, z);
      const after = under(v, at);
      // far out, a point that falls outside the small frame keeps its place too, as long as the frame stays in the body
      if (z >= 0.5) assert.ok(near(before, after), `${z}× at ${at.x},${at.y}: ${before} vs ${after}`);
    }
  }
});

test('zoomed out, the frame is smaller than the body and the canvas shows around it', () => {
  const f = frame(body, film, zoomAt(body, film, WHOLE, 0.25));
  assert.ok(Math.abs(f.image.width - 250) < 1e-9);
  assert.ok(f.image.x > 0 && f.image.y > 0);
  assert.deepEqual(
    [f.mask.width, f.mask.height],
    [Math.round(f.image.x + f.image.width) - Math.round(f.image.x), Math.round(f.image.y + f.image.height) - Math.round(f.image.y)],
  );
});

test('the zoom buttons step through stops, and never past the ends', () => {
  assert.equal(stepZoom(1, 1), 1.5);
  assert.equal(stepZoom(1, -1), 0.75);
  assert.equal(stepZoom(MAX_ZOOM, 1), MAX_ZOOM);
  assert.equal(stepZoom(MIN_ZOOM, -1), MIN_ZOOM);
  assert.equal(stepZoom(2.5, -1), 2);
});

test('an inset fits 1× inside the margins while panning reaches edge-to-edge of the full canvas', () => {
  const inset = { top: 16, left: 24, right: 16 };
  const whole = frame(body, film, WHOLE, inset);
  assert.deepEqual(round(whole.image), { x: 24, y: 16, width: 960, height: 540 });
  // panning up and left moves smoothly into the inset margins (and past 0) without clipping at x=24 / y=16
  const panned = frame(body, film, panBy(body, film, WHOLE, -20, -16, inset), inset);
  assert.deepEqual(round(panned.image), { x: 4, y: 0, width: 960, height: 540 });
  assert.deepEqual(panned.mask, { left: 4, top: 0, width: 960, height: 540 });
});
