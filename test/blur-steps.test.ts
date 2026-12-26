// The blur a 0.x project's transition converts to for a σ (engine/convert-look.ts drawn): none where the export (Chromium's three box
// blurs, d = ⌊σ·3√(2π)/4 + ½⌋ px wide) draws none, and otherwise a σ that gives the export back the same boxes, so
// the film is unchanged and WebKit's true Gaussian shows the film's step.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_BLUR_SIGMA, cssBlur, drawn } from '../engine/convert-look.ts';

const box = (s: number) => Math.floor((s * 3 * Math.sqrt(2 * Math.PI)) / 4 + 0.5);

test('under 0.8 px nothing is drawn, as in the export', () => {
  for (let s = 0; s < MIN_BLUR_SIGMA - 0.002; s += 0.01) assert.equal(drawn(s), 0, `σ ${s}`);
  assert.equal(cssBlur(0.5), '');
  assert.ok(drawn(MIN_BLUR_SIGMA) > 0);
});

test('every σ up to six-px boxes draws the same boxes in the export, the CSS one at any scale too', () => {
  for (let s = MIN_BLUR_SIGMA; s < 3.4; s += 0.01) {
    assert.equal(box(drawn(s)), box(s), `σ ${s.toFixed(2)}`);
    for (const k of [0.5, 1, 1.5, 3]) {
      const css = Number(/blur\(([\d.]+)px\)/.exec(cssBlur(s, k))![1]);
      assert.equal(box(css * k), box(s), `σ ${s.toFixed(2)} at ${k}`);
    }
  }
});

test('within a step every σ draws alike', () => {
  assert.equal(drawn(0.8), drawn(1.3));
  assert.equal(drawn(1.4), drawn(1.8));
  assert.notEqual(drawn(1.3), drawn(1.4));
});
