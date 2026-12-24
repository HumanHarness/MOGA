// The timeline's time zoom (studio/features/timeline-zoom.ts, #1827): zooming about a point keeps the moment under it
// and stays between fit and the most; Ctrl or ⌘ and the wheel zoom, Shift or a sideways wheel scrolls time, and the
// wheel alone up and down is left to the rows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aboutPoint, pageFrom, timeWheel } from '../studio/features/timeline-zoom.ts';

const keys = (o: Partial<{ control: boolean; platform: boolean; shift: boolean }> = {}) => ({ control: false, platform: false, shift: false, ...o });

test('zooming about a point keeps the moment under it', () => {
  const v = aboutPoint({ pps: 100, from: 2 }, 2, 300, 10, 1000);
  assert.equal(v.pps, 200);
  // 300 points in was 2 + 3 = 5 s before, and is still
  assert.equal(v.from + 300 / v.pps, 5);
});

test('the zoom stays between the least and the most', () => {
  assert.equal(aboutPoint({ pps: 100, from: 0 }, 100, 0, 10, 960).pps, 960);
  assert.equal(aboutPoint({ pps: 100, from: 0 }, 0.001, 0, 10, 960).pps, 10);
});

test('Ctrl or ⌘ and the wheel zoom: up (toward the start) in, down out', () => {
  const up = timeWheel({ delta: { x: 0, y: -40 }, deltaMode: 'points', modifiers: keys({ control: true }) });
  assert.ok(up && 'zoom' in up && up.zoom > 1);
  const down = timeWheel({ delta: { x: 0, y: 1 }, deltaMode: 'lines', modifiers: keys({ platform: true }) });
  assert.ok(down && 'zoom' in down && down.zoom < 1);
});

test('Shift and the wheel, or a sideways wheel, scroll time; the wheel alone is the rows', () => {
  assert.deepEqual(timeWheel({ delta: { x: 0, y: 30 }, deltaMode: 'points', modifiers: keys({ shift: true }) }), { scroll: 30 });
  assert.deepEqual(timeWheel({ delta: { x: -12, y: 2 }, deltaMode: 'points', modifiers: keys() }), { scroll: -12 });
  assert.equal(timeWheel({ delta: { x: 0, y: 30 }, deltaMode: 'points', modifiers: keys() }), null);
});

test('at minimum zoom, a manual scroll reaches a clip beyond the end and playback can turn back', () => {
  assert.equal(pageFrom(9, 6, 10, 6, null), 4);
  assert.equal(pageFrom(4, 6, 10, 6, 1), 0);
  assert.equal(pageFrom(4, 6, 6, 6, null), 0);
  assert.equal(pageFrom(0, 3, 10, 6, 3), 3);
  assert.equal(pageFrom(0, 3, 10, 6, 5), 3);
});
