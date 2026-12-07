// The play bar zoomed in (studio/features/time-view.ts): the wheel and a pinch zoom about the pointer, a sideways swipe
// moves the window zoomed in and scrubs zoomed out, the window stays inside the stretch, turns page by page after a
// playhead that moves on past it, and Alt / Shift slow and speed a drag of time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LINE } from '../studio/features/wheel-scrub.ts';
import { barWheel, clampView, isWhole, keep, MIN_SPAN, panBy, pinchView, shownView, timeSpeed, zoomAbout, type Span } from '../studio/features/time-view.ts';

const full: Span = { from: 0, to: 10 };
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);
const mods = (m: Partial<{ shift: boolean; alt: boolean; control: boolean; platform: boolean }> = {}) => ({
  shift: false,
  alt: false,
  control: false,
  platform: false,
  ...m,
});
const wheel = (x: number, y: number, deltaMode: 'lines' | 'points', m = mods()) => ({ delta: { x, y }, deltaMode, modifiers: m });
// a bar 1000 points wide over a 10 s film at 30 fps, the playhead at 5 s
const onBar = (e: ReturnType<typeof wheel>, view: Span = full, x = 500) => barWheel(e, view, full, 5, x, 1000, 30);

test('a mouse wheel up over the bar zooms in about the pointer, down zooms out', () => {
  const r = onBar(wheel(0, -3, 'lines'), full, 250);
  assert.ok(r && 'view' in r);
  const v = r.view;
  assert.ok(v.to - v.from < 10, 'narrower');
  // the moment under the pointer (2.5 s, a quarter of the way) stays a quarter of the way along
  close((2.5 - v.from) / (v.to - v.from), 0.25);
  const back = onBar(wheel(0, 3, 'lines'), v, 250);
  assert.ok(back && 'view' in back);
  close(back.view.from, 0);
  close(back.view.to, 10);
});

test('Ctrl/⌘ + a touchpad wheel (a browser pinch) zooms; a pinch zooms the same way', () => {
  const r = onBar(wheel(0, -50, 'points', mods({ control: true })));
  assert.ok(r && 'view' in r && r.view.to - r.view.from < 10);
  const m = onBar(wheel(0, -50, 'points', mods({ platform: true })));
  assert.ok(m && 'view' in m && m.view.to - m.view.from < 10);
  const p = pinchView(full, full, 1, 500, 1000);
  close(p.to - p.from, 5);
  close(p.from, 2.5);
});

test('zoomed out, two fingers sideways or Shift + wheel scrub over the bar; up and down on a touchpad does nothing', () => {
  const r = onBar(wheel(100, 0, 'points'));
  assert.ok(r && 't' in r);
  close(r.t, 6);
  const s = onBar(wheel(0, 3, 'lines', mods({ shift: true })));
  assert.ok(s && 't' in s);
  close(s.t, 5 + ((3 * LINE) / 1000) * 10);
  assert.equal(onBar(wheel(0, 40, 'points')), null);
});

test('zoomed in, a sideways swipe moves the window under the fingers and leaves the playhead', () => {
  const view = { from: 2, to: 4 };
  const r = onBar(wheel(500, 0, 'points'), view);
  assert.ok(r && 'view' in r);
  close(r.view.from, 3);
  close(r.view.to, 5);
});

test('Alt + a mouse wheel over the bar steps a frame a notch', () => {
  const r = onBar(wheel(0, 3, 'lines', mods({ alt: true })));
  assert.ok(r && 't' in r);
  close(r.t, 151 / 30);
});

test('the window stays inside the stretch and never under the least span', () => {
  const v = zoomAbout(full, full, 5, 1000);
  close(v.to - v.from, MIN_SPAN);
  const edge = panBy({ from: 8, to: 9 }, full, 5);
  close(edge.from, 9);
  close(edge.to, 10);
  const c = clampView({ from: -3, to: 20 }, full);
  assert.deepEqual(c, full);
  assert.ok(isWhole(zoomAbout({ from: 2, to: 3 }, full, 2.5, 0.01), full));
});

test('zoomed all the way out, nothing is kept: the bar shows the whole stretch', () => {
  assert.equal(keep(full, full, 5), null);
  assert.deepEqual(shownView(null, full, 5), full);
});

test('a window kept for another stretch (another tab) is not used', () => {
  const z = keep({ from: 2, to: 4 }, full, 3)!;
  assert.deepEqual(shownView(z, { from: 0, to: 12 }, 3), { from: 0, to: 12 });
});

test('moved away by hand from a still playhead, the window stays put', () => {
  const z = keep({ from: 6, to: 8 }, full, 3)!;
  assert.deepEqual(shownView(z, full, 3), { from: 6, to: 8 });
});

test('a playhead that moves on past the window turns it page by page', () => {
  const z = keep({ from: 2, to: 4 }, full, 3)!;
  assert.deepEqual(shownView(z, full, 3.5), { from: 2, to: 4 });
  assert.deepEqual(shownView(z, full, 4.5), { from: 4, to: 6 });
  assert.deepEqual(shownView(z, full, 9.9), { from: 8, to: 10 });
  assert.deepEqual(shownView(z, full, 0.5), { from: 0, to: 2 });
});

test('Alt drags time a tenth as fast, Shift three times', () => {
  assert.equal(timeSpeed({}), 1);
  assert.equal(timeSpeed({ alt: true }), 0.1);
  assert.equal(timeSpeed({ shift: true }), 3);
  // both held: the slow one, for the finest work
  assert.equal(timeSpeed({ alt: true, shift: true }), 0.1);
});
