import assert from 'node:assert/strict';
import { path, obj, scatter, transform } from './points.ts';
import { frame, sheet } from './study.mjs';

const line = path('M0 0 L1 0 L1 3');
const mesh = obj(`v 0 0 0
v 1 0 0
v 0 1 0
v 0 0 3
f 1 2 3
f 1 2 4`);
const count = 10000;
for (const geometry of [line, mesh]) {
  const points = scatter(geometry, count, 7);
  const prefix = scatter(geometry, 16, 7);
  assert.deepEqual(points.slice(0, 16), prefix);
  assert.notDeepEqual(prefix, scatter(geometry, 16, 8));
  assert.deepEqual(scatter(geometry, 0, 7), []);
  points.forEach(({ index, part, x, y, z }, i) => {
    assert.equal(index, i);
    assert.ok(x >= 0 && x <= 1 && y >= 0 && z >= 0);
    if (geometry === line) assert.ok(z === 0 && (part === 0 ? y === 0 : x === 1 && y <= 3));
    else assert.ok(part === 0 ? z === 0 && x + y <= 1 : y === 0 && x + z / 3 <= 1);
  });
  for (const part of [0, 1]) {
    const subset = points.filter((p) => p.part === part);
    assert.ok(Math.abs(subset.length / count - (part === 0 ? 0.25 : 0.75)) < 0.02);
    const mean =
      geometry === line
        ? [
            [0.5, 0, 0],
            [1, 1.5, 0],
          ]
        : [
            [1 / 3, 1 / 3, 0],
            [1 / 3, 0, 1],
          ];
    for (const [i, key] of ['x', 'y', 'z'].entries()) {
      const observed = subset.reduce((sum, p) => sum + p[key], 0) / subset.length;
      assert.ok(Math.abs(observed - mean[part][i]) < 0.04);
    }
  }
}
const p = { index: 7, part: 1, x: 2, y: 3, z: 4 };
assert.deepEqual(transform([p], [0, 0, 2, 10, 0, -3, 0, 20, -1, 0, 0, 5]), [{ index: 7, part: 1, x: 18, y: 11, z: 3 }]);
assert.equal(p.x, 2);
assert.deepEqual(path('M0 0 L1 0 L1 1 Z').at(-1), [
  [1, 1, 0],
  [0, 0, 0],
]);
assert.throws(() => path('M0 0 C1 2 3 4 5 6'), /Expected L/);
assert.throws(() => path('M0 0 L1 Infinity'), /coordinate/);
assert.throws(() => obj('v 0 0 0\nf 1 2 3'), /line 2/);
assert.throws(() => obj('f 1 2 3 4'), /triangular/);
assert.throws(() => obj('mtllib x.mtl'), /line 1/);
assert.throws(() => scatter(obj('v 0 0 0\nf 1 1 1'), 2, 0), /Degenerate/);
assert.throws(() => scatter(path('M0 0 L0 0'), 2, 0), /Degenerate/);
assert.throws(() => scatter([], 1, 0), /Empty/);
assert.throws(() => scatter(line, -1, 0), /points/);
assert.throws(() => scatter(line, 1, NaN), /seed/);
assert.throws(() => transform([p], []), /matrix/);
const a = frame(60);
assert.notDeepEqual(a, frame(0));
assert.deepEqual(
  a.map((p) => p.index),
  frame(90).map((p) => p.index),
);
assert.deepEqual(a, frame(60));
const svg = sheet();
assert.equal(svg.match(/<circle /g).length, a.length * 4);
assert.doesNotMatch(svg, /NaN|Infinity/);
if (process.argv.includes('--svg')) process.stdout.write(svg);
else console.log('PASS: length, area, centroids, transforms, identity, seeks, invalid inputs and SVG');
