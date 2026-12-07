// The curve area zoomed and moved (studio/features/curve-zoom.ts): the wheel and a pinch zoom time and value about the
// pointer, Alt + wheel the value only, two fingers move it as a page scrolls, the hand drags it under the pointer, and
// the plot's height stays between its least and most.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampHeight, handDrag, PLOT_MAX, PLOT_MIN, plotPinch, plotWheel, zoomRange, type Frame, type Range } from '../studio/features/curve-zoom.ts';

const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
// a plot 1000 points wide from x = 100, its curve from y = 20 to y = 220, over 10 s and values 0 … 100
const f: Frame = { left: 100, width: 1000, top: 20, bottom: 220 };
const full = { from: 0, to: 10 };
const r: Range = [0, 100];
const mods = (m: Partial<{ shift: boolean; alt: boolean; control: boolean; platform: boolean }> = {}) => ({
  shift: false,
  alt: false,
  control: false,
  platform: false,
  ...m,
});
const wheel = (x: number, y: number, deltaMode: 'lines' | 'points', m = mods()) => ({ delta: { x, y }, deltaMode, modifiers: m });
// the point (2.5 s, 75) is at x = 350, y = 70
const at = { x: 350, y: 70 };

test('a mouse wheel up zooms time and value in about the pointer', () => {
  const z = plotWheel(wheel(0, -3, 'lines'), at, f, full, full, r)!;
  assert.ok(z.time && z.range);
  assert.ok(z.time.to - z.time.from < 10 && z.range[1] - z.range[0] < 100);
  // the point under the pointer stays under it
  close((2.5 - z.time.from) / (z.time.to - z.time.from), 0.25);
  close((75 - z.range[0]) / (z.range[1] - z.range[0]), 0.75);
});

test('Alt + a mouse wheel zooms the value only', () => {
  const z = plotWheel(wheel(0, -3, 'lines', mods({ alt: true })), at, f, full, full, r)!;
  assert.equal(z.time, undefined);
  assert.ok(z.range && z.range[1] - z.range[0] < 100);
});

test('Ctrl + a touchpad wheel (a browser pinch) and a pinch zoom both', () => {
  const z = plotWheel(wheel(0, -40, 'points', mods({ control: true })), at, f, full, full, r)!;
  assert.ok(z.time && z.range);
  const p = plotPinch(1, at, f, full, full, r);
  close(p.time.to - p.time.from, 5);
  close(p.range[1] - p.range[0], 50);
});

test('two fingers move the plot as a page scrolls: left shows later, up shows lower values', () => {
  const view = { from: 2, to: 4 };
  const z = plotWheel(wheel(500, 100, 'points'), at, f, view, full, r)!;
  close(z.time!.from, 3);
  // a hundred points is half the curve's height: half the range lower
  close(z.range![0], -50);
  // Shift + a mouse wheel moves along time only
  const s = plotWheel(wheel(0, 3, 'lines', mods({ shift: true })), at, f, view, full, r)!;
  assert.ok(s.time && s.time.from > 2);
  assert.equal(s.range, undefined);
});

test('the hand moves the plot under the pointer', () => {
  const view = { from: 2, to: 4 };
  const z = handDrag(500, 100, f, view, full, r);
  // dragged right by half the width: a second earlier; down by half the height: half the range higher
  close(z.time.from, 1);
  close(z.range[0], 50);
});

test('a zoomed range never collapses', () => {
  const z = zoomRange([0, 1], 0.5, 1e12);
  assert.ok(z[1] - z[0] > 0);
});

test('the plot height stays between its least and most', () => {
  assert.equal(clampHeight(10), PLOT_MIN);
  assert.equal(clampHeight(5000), PLOT_MAX);
  assert.equal(clampHeight(300.4), 300);
});
