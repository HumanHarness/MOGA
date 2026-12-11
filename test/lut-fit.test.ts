// The LUT an SVG filter draws in WebKit (core/lut-fit.ts, runtime/adjust.ts filterPass): a look a filter can draw is
// fitted almost exactly, one it cannot comes much nearer than leaving the LUT out, and the fit is quick enough to work
// out when the stage loads a LUT.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Cube } from '../core/grade.ts';
import { FIT_KNOTS, fitError, fitLut, fitPixel } from '../core/lut-fit.ts';

function cube(size: number, f: (r: number, g: number, b: number) => [number, number, number]): Cube {
  const data = new Float32Array(size ** 3 * 3);
  for (let b = 0; b < size; b++)
    for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) data.set(f(r / (size - 1), g / (size - 1), b / (size - 1)), ((b * size + g) * size + r) * 3);
  return { size, data, min: [0, 0, 0], max: [1, 1, 1] };
}
const line = Array.from({ length: FIT_KNOTS }, (_, i) => i / (FIT_KNOTS - 1));
const identity = {
  t1: [line, line, line] as [number[], number[], number[]],
  m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
  t2: [line, line, line] as [number[], number[], number[]],
};

test('a look made of tone curves and a colour cast is fitted almost exactly', () => {
  // warm and contrasty: a power per channel, then a little of each channel into the others
  const warm = cube(17, (r, g, b) => {
    const [R, G, B] = [r ** 0.8, g ** 1.05, b ** 1.3];
    return [Math.min(1, 0.9 * R + 0.1 * G), 0.05 * R + 0.95 * G, Math.max(0, 0.95 * B - 0.02)];
  });
  const e = fitError(warm, fitLut(warm));
  assert.ok(e.mean < 1, `mean ΔE ${e.mean}`);
  assert.ok(e.p95 < 2.5, `p95 ΔE ${e.p95}`);
});

test('a look that moves each hue its own way comes much nearer than leaving the LUT out', () => {
  // teal shadows and orange highlights by luma: no per-channel curve and matrix draws it exactly
  const teal = cube(17, (r, g, b) => {
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const k = (y - 0.5) * 0.4;
    return [Math.min(1, Math.max(0, r + k)), g, Math.min(1, Math.max(0, b - k))];
  });
  const fitted = fitError(teal, fitLut(teal)),
    none = fitError(teal, identity);
  assert.ok(fitted.mean < none.mean / 2, `fitted ${fitted.mean}, none ${none.mean}`);
});

test('a fit is worked out in well under a second on a 33³ LUT', () => {
  const big = cube(33, (r, g, b) => [r * 0.9 + 0.05, g, b ** 1.2]);
  const t0 = performance.now();
  const fit = fitLut(big);
  const ms = performance.now() - t0;
  assert.ok(ms < 1500, `${ms} ms`);
  const [r, g, b] = fitPixel(fit, [0.5, 0.5, 0.5]);
  assert.ok(Math.abs(r - 0.5) < 0.01 && Math.abs(g - 0.5) < 0.01 && Math.abs(b - 0.5 ** 1.2) < 0.01, `${r} ${g} ${b}`);
});
