// <m3e-shape>'s outline (packages/m3e/m3e-shape/shapes.ts): stretched as a whole, or by its middle so its ends stay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pointsPath, shapePoints } from '../packages/m3e/m3e-shape/shapes.ts';

const points = (d: string): [number, number][] =>
  d
    .slice(1, -1)
    .split('L')
    .map((p) => p.split(' ').map(Number) as [number, number]);
const box = (pts: [number, number][]) => ({
  x0: Math.min(...pts.map((p) => p[0])),
  x1: Math.max(...pts.map((p) => p[0])),
  y0: Math.min(...pts.map((p) => p[1])),
  y1: Math.max(...pts.map((p) => p[1])),
});

test('a circle stretched by its middle is a bar with round ends; stretched as a whole, an oval', () => {
  const circle = shapePoints('circle');
  const bar = points(pointsPath(circle, 600, 20, 0, 'ends'));
  const b = box(bar);
  assert.ok(Math.abs(b.x0) < 0.5 && Math.abs(b.x1 - 600) < 0.5 && Math.abs(b.y0) < 0.5 && Math.abs(b.y1 - 20) < 0.5);
  // the long sides are straight: every point away from the round ends lies on the top or bottom edge
  const middle = bar.filter(([x]) => x > 20 && x < 580);
  assert.ok(middle.length > 0 && middle.every(([, y]) => y < 0.5 || y > 19.5));
  // the ends are half circles of the bar's height
  const end = bar.filter(([x]) => x < 10);
  assert.ok(end.every(([x, y]) => Math.abs(Math.hypot(x - 10, y - 10) - 10) < 0.5));
  // as a whole it is an oval: points between the ends are off the edges
  const oval = points(pointsPath(circle, 600, 20, 0, 'scale')).filter(([x]) => x > 20 && x < 580);
  assert.ok(oval.some(([, y]) => y > 1 && y < 19));
  // square, both read the same
  assert.equal(pointsPath(circle, 200, 200, 30, 'ends'), pointsPath(circle, 200, 200, 30, 'scale'));
});
