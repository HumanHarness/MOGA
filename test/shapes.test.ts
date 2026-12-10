// A shape's kind as the path it draws (core/shapes.ts): an ellipse, a polygon and a star fill their box, corners
// rounded by radius, whole sides, and the values a person tunes on a shape (element_params, set_param).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cornersOf, drawsPath, kindPath, pathOf, roundedPath } from '../core/shapes.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';
import { TYPE_PROPS } from '../core/props.ts';

process.env.MOGA_HOME ??= fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));

test('a polygon and a star have their corners on the ellipse their box holds, the first at the top', () => {
  const tri = cornersOf('polygon', 200, 100, 3, 0.5);
  assert.equal(tri.length, 3);
  assert.deepEqual(tri[0], [100, 0]);
  // a star alternates outer and inner corners; sides are its points, rounded to a whole number
  const star = cornersOf('star', 200, 200, 5.4, 0.5);
  assert.equal(star.length, 10);
  const r = (p: [number, number]) => Math.hypot(p[0] - 100, p[1] - 100);
  assert.ok(Math.abs(r(star[0]!) - 100) < 1e-9 && Math.abs(r(star[1]!) - 50) < 1e-9);
  // fewer than the least is the least: a polygon has 3 sides, a star 2 points
  assert.equal(cornersOf('polygon', 10, 10, 1, 0).length, 3);
  assert.equal(cornersOf('star', 10, 10, 0, 0).length, 4);
});

test('kindPath: an ellipse is two arcs, a sharp polygon straight lines, a rounded one a curve at each corner', () => {
  assert.equal(kindPath({ kind: 'ellipse' }, 200, 100), 'M0 50 A100 50 0 1 1 200 50 A100 50 0 1 1 0 50 Z');
  const sharp = kindPath({ kind: 'polygon', sides: 4 }, 100, 100)!;
  assert.match(sharp, /^M50 0 L100 50 L50 100 L0 50 Z$/);
  const round = kindPath({ kind: 'polygon', sides: 4, radius: 10 }, 100, 100)!;
  assert.equal((round.match(/Q/g) ?? []).length, 4);
  // a radius past half an edge rounds no further than its middle
  assert.equal(
    roundedPath(
      [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      1000,
    ),
    roundedPath(
      [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      50,
    ),
  );
  // no kind: its own d, or a box
  assert.equal(kindPath({}, 10, 10), null);
  assert.equal(pathOf({ d: 'M0 0 L1 1' }, 10, 10), 'M0 0 L1 1');
  assert.equal(pathOf({ kind: 'ellipse', d: 'M0 0' }, 2, 2).startsWith('M0 1 A'), true);
  assert.equal(drawsPath({}), false);
  assert.equal(drawsPath({ kind: 'star' }), true);
  assert.equal(drawsPath({ kind: 'blob' }), false);
});

test("a shape's kind and its values are tuned and keyframed like any other", async () => {
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
  await run('put_composition', {
    name: 'c',
    composition: {
      version: 2,
      meta: { width: 640, height: 360, fps: 30, duration: 2 },
      elements: [{ id: 'mark', type: 'shape', props: { x: 320, y: 180, w: 200, h: 200, fill: '#3ddc84' } }],
    },
  });
  const names = async () => (await run('element_params', { composition: 'c', element: 'mark' })).params.map((p: { name: string }) => p.name);
  const transform = ['anchorX', 'anchorY', 'x', 'y', 'scale', 'rotate', 'opacity'];
  // a box: its kind (none), corner radius and paint
  assert.deepEqual(await names(), ['kind', 'radius', 'fill', 'stroke', 'strokeWidth', ...transform]);
  await run('set_param', { composition: 'c', element: 'mark', name: 'kind', value: 'star' });
  assert.deepEqual(await names(), ['kind', 'sides', 'inner', 'radius', 'fill', 'stroke', 'strokeWidth', ...transform]);
  await assert.rejects(run('set_param', { composition: 'c', element: 'mark', name: 'kind', value: 'blob' }));
  // its points step from 5 to 8, its inner radius breathes
  await run('set_param', { composition: 'c', element: 'mark', name: 'sides', value: 5, t: 0 });
  await run('set_param', { composition: 'c', element: 'mark', name: 'sides', value: 8, t: 1 });
  const r = await run('element_params', { composition: 'c', element: 'mark' });
  const sides = r.params.find((p: { name: string }) => p.name === 'sides');
  assert.deepEqual(
    sides.stops.map((s: { t: number; v: number }) => [s.t, s.v]),
    [
      [0, 5],
      [1, 8],
    ],
  );
  // an ellipse has no sides and no corners
  await run('set_param', { composition: 'c', element: 'mark', name: 'kind', value: 'ellipse' });
  assert.deepEqual(await names(), ['kind', 'fill', 'stroke', 'strokeWidth', ...transform]);
  // and the document's props know them (lint, edit_elements)
  for (const k of ['kind', 'sides', 'inner']) assert.ok(TYPE_PROPS.shape.includes(k));
});
