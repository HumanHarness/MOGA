// The wheel over the preview: a touchpad's sideways swipe, Shift + wheel and a plain mouse wheel scrub; Alt + a mouse
// wheel steps a frame a notch; a touchpad's up-and-down swipe leaves the playhead alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LINE, sidewaysScrub, wheelScrub, type Wheel } from '../studio/features/wheel-scrub.ts';

const none = { shift: false, alt: false };
const wheel = (x: number, y: number, deltaMode: Wheel['deltaMode'], modifiers = none): Wheel => ({ delta: { x, y }, deltaMode, modifiers });
// a 10 s film at 30 fps on a preview 800 points wide
const at = (e: Wheel, t = 5) => wheelScrub(e, t, 10, 800, 30);
const close = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test('a touchpad swipe sideways scrubs: the frame width is the whole film', () => {
  close(at(wheel(80, 5, 'points')), 6);
  close(at(wheel(-80, 5, 'points')), 4);
});

test('a touchpad swipe up or down leaves the playhead alone', () => {
  assert.equal(at(wheel(0, 40, 'points')), null);
  assert.equal(at(wheel(3, 40, 'points')), null);
});

test('a mouse wheel scrubs: down goes forward, up goes back, a notch as far as three lines', () => {
  // one notch on Windows' default: 3 lines of 16 points
  const notch = ((3 * LINE) / 800) * 10;
  close(at(wheel(0, 3, 'lines')), 5 + notch);
  close(at(wheel(0, -3, 'lines')), 5 - notch);
});

test('Shift + wheel still scrubs, a mouse or a touchpad', () => {
  close(at(wheel(0, 3, 'lines', { shift: true, alt: false })), 5 + ((3 * LINE) / 800) * 10);
  close(at(wheel(0, 80, 'points', { shift: true, alt: false })), 6);
  // macOS turns Shift + wheel sideways itself
  close(at(wheel(80, 0, 'points', { shift: true, alt: false })), 6);
});

test('Alt + a mouse wheel steps a whole frame a notch', () => {
  const alt = { shift: false, alt: true };
  close(at(wheel(0, 3, 'lines', alt)), 151 / 30);
  close(at(wheel(0, -3, 'lines', alt)), 149 / 30);
  // a fast spin that comes as two notches at once steps two frames
  close(at(wheel(0, 6, 'lines', alt)), 152 / 30);
  // a notch of one line (a changed system setting) still steps one
  close(at(wheel(0, 1, 'lines', alt)), 151 / 30);
  // from between frames it lands on a whole one
  close(at(wheel(0, 3, 'lines', alt), 5.01), 151 / 30);
});

test('the playhead stays inside the film', () => {
  close(at(wheel(0, -300, 'lines'), 0.2), 0);
  close(at(wheel(0, 300, 'lines'), 9.8), 10);
  close(at(wheel(0, 3, 'lines', { shift: false, alt: true }), 10), 299 / 30);
  close(at(wheel(0, -3, 'lines', { shift: false, alt: true }), 0), 0);
});

test('nothing to scrub: no film, no width, no movement', () => {
  assert.equal(wheelScrub(wheel(0, 3, 'lines'), 0, 0, 800, 30), null);
  assert.equal(wheelScrub(wheel(0, 3, 'lines'), 0, 10, 0, 30), null);
  assert.equal(at(wheel(0, 0, 'lines')), null);
});

test('around the frame only a sideways move scrubs: a mouse wheel up and down and Alt are left alone', () => {
  const around = (e: Wheel, t = 5) => sidewaysScrub(e, t, 10, 800, 30);
  close(around(wheel(80, 5, 'points')), 6);
  close(around(wheel(-80, 5, 'points')), 4);
  close(around(wheel(0, 80, 'points', { shift: true, alt: false })), 6);
  assert.equal(around(wheel(0, 40, 'points')), null);
  assert.equal(around(wheel(0, 3, 'lines')), null);
  assert.equal(around(wheel(0, 3, 'lines', { shift: false, alt: true })), null);
});
