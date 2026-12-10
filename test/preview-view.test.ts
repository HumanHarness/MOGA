// The preview's zoom: which wheel zooms, which pans, and which is left to the time rules (wheel-scrub.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fittedPreview, frame, panBy, previewWheel, stepZoom, zoomAt, WHOLE } from '../studio/features/preview-view.ts';

test('the first fit needs two measured dimensions and counts device pixels on the limiting axis', () => {
  const room = { width: 616, height: 500 };
  const landscape = { width: 1920, height: 1080 };
  assert.deepEqual(fittedPreview(room, landscape, 2, 1), { share: 1232 / 1920, dpr: 2 });
  assert.deepEqual(fittedPreview(room, { width: 1080, height: 1920 }, 2, 1), { share: 1000 / 1920, dpr: 2 });
  assert.equal(fittedPreview(room, landscape, 0, 1), null);
  assert.equal(fittedPreview(room, null, 2, 1), null);
  assert.equal(fittedPreview({ width: 0, height: 500 }, landscape, 2, 1), null);
  assert.equal(fittedPreview(room, { width: 1080, height: 0 }, 2, 1), null);
});

const wheel = (x: number, y: number, mode: 'points' | 'lines' = 'points', mods: Record<string, boolean> = {}) => ({
  delta: { x, y },
  deltaMode: mode,
  modifiers: { shift: false, alt: false, ...mods },
});

test('Ctrl or ⌘ with a wheel or two fingers zooms, in toward the fingers moving up', () => {
  const pinch = previewWheel(wheel(0, -10, 'points', { control: true }), false);
  assert.ok(pinch && 'zoom' in pinch && pinch.zoom > 1);
  const notch = previewWheel(wheel(0, 3, 'lines', { platform: true }), true);
  assert.ok(notch && 'zoom' in notch && notch.zoom < 1);
  // a mouse notch is about 1.2×
  const one = previewWheel(wheel(0, -3, 'lines', { control: true }), false) as {
    zoom: number;
  };
  assert.ok(one.zoom > 1.15 && one.zoom < 1.25);
});

test('zoomed in, two fingers move the picture with them; at 1× they are left to time', () => {
  assert.deepEqual(previewWheel(wheel(30, -12), true), {
    pan: { x: -30, y: 12 },
  });
  assert.equal(previewWheel(wheel(30, 0), false), null);
});

test('a mouse wheel and Shift + wheel stay with time at any zoom', () => {
  assert.equal(previewWheel(wheel(0, 3, 'lines'), true), null);
  assert.equal(previewWheel(wheel(0, 20, 'points', { shift: true }), true), null);
});

const body = { width: 1000, height: 700 };
const film = { width: 1920, height: 1080 };
// the film point under a body point
const under = (v: Parameters<typeof frame>[2], at: { x: number; y: number }) => {
  const f = frame(body, film, v);
  return [(at.x - f.mask.left - f.image.x) / f.image.width, (at.y - f.mask.top - f.image.y) / f.image.height];
};

test('at 1× the frame fits the body as before and nothing pans', () => {
  const f = frame(body, film, WHOLE);
  assert.deepEqual(f.mask, { left: 0, top: 0, width: 1000, height: 562 });
  assert.equal(f.pannable, false);
  assert.deepEqual(panBy(body, film, WHOLE, 40, 40), WHOLE);
});

test('a zoom about the pointer keeps the film point under it, as the frame grows to the whole body', () => {
  const at = { x: 700, y: 200 };
  const before = under(WHOLE, at);
  const v = zoomAt(body, film, WHOLE, 3, at);
  assert.deepEqual(frame(body, film, v).mask, {
    left: 0,
    top: 0,
    width: 1000,
    height: 700,
  });
  const after = under(v, at);
  assert.ok(Math.abs(before[0]! - after[0]!) < 1e-9 && Math.abs(before[1]! - after[1]!) < 1e-9, `${before} vs ${after}`);
  // and back out to 1× the frame is whole again
  assert.deepEqual(frame(body, film, zoomAt(body, film, v, 1, at)), frame(body, film, WHOLE));
});

test('while the frame is still shorter than the body, a zoom about a low point keeps it there too', () => {
  // the frame is 562 of the body's 700 points tall at 1×, so up to about 1.25× it is shorter than the body
  for (const at of [
    { x: 300, y: 500 },
    { x: 500, y: 60 },
  ]) {
    let v = WHOLE;
    for (const z of [1.1, 1.2, 1.5, 3, 8]) {
      const before = under(v, at);
      v = zoomAt(body, film, v, z, at);
      const after = under(v, at);
      assert.ok(Math.abs(before[0]! - after[0]!) < 1e-9 && Math.abs(before[1]! - after[1]!) < 1e-9, `${z}×: ${before} vs ${after}`);
      const f = frame(body, film, v);
      // the frame never comes down past the body's top, and shows at least as much of its height as at 1×
      assert.ok(f.mask.top === 0 && f.image.y <= 0 && f.mask.height >= 562, JSON.stringify(f.mask));
    }
  }
});

test('a pan never shows space above the frame, nor less of the frame than at 1×', () => {
  const v = zoomAt(body, film, WHOLE, 2, { x: 500, y: 300 });
  const up = frame(body, film, panBy(body, film, v, 0, 99999));
  assert.equal(up.image.y, 0);
  const down = frame(body, film, panBy(body, film, v, 0, -99999));
  assert.equal(down.mask.height, Math.ceil(562.5));
  assert.equal(down.image.y + down.image.height, down.mask.height);
});

test('the picture always covers what shows: a pan past its edge stops there', () => {
  const v = panBy(body, film, { zoom: 2, centre: { x: 0.5, y: 0.5 } }, 99999, 0);
  const f = frame(body, film, v);
  assert.equal(f.image.x, 0);
  assert.ok(f.image.x + f.image.width >= f.mask.width);
  assert.equal(stepZoom(1, 1), 1.5);
  assert.equal(stepZoom(8, 1), 8);
  assert.equal(stepZoom(1.2, -1), 1);
});

test('a zoomed web view recovers the fitted scale from the visible mask at either pan limit', () => {
  for (const [width, height, aspect, zoom] of [
    [447, 480, 16 / 9, 8],
    [1956.69, 1732.79, 1 / 22, 1.00001],
  ] as const) {
    for (const edge of [0, 1]) {
      const f = frame({ width, height }, { width: aspect, height: 1 }, { zoom, centre: { x: edge, y: edge } });
      const { width: mw, height: mh } = f.mask;
      const displayedWidth = Math.max(mw, mh * aspect, Math.min(mw, mh * aspect) * zoom);
      assert.ok(Math.abs(displayedWidth - f.image.width) < 1e-6);
      assert.ok(f.image.x + f.image.width >= mw - 1e-6 && f.image.y + f.image.height >= mh - 1e-6);
    }
  }
});
