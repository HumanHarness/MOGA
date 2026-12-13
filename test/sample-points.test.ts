import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, tmpProject } from './helpers.ts';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { kindPath } from '../core/shapes.ts';
import type { SamplePoint } from '../core/sample-points.ts';
import type { TsxTree } from '../core/tsx-tree.ts';
import { valueAt, valueOf } from '../studio/features/tsx-values.ts';

const dir = tmpProject();
const ctx = createContext(dir);
const line = { kind: 'path', source: 'M0 0 L1 0 L1 3', count: 4000 };
const mesh = { kind: 'obj', source: 'v 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 3\nf 1 2 3\nf 1 2 4', count: 4000 };
async function sample(input: Record<string, unknown>) {
  return ((await registry.run('sample_points', input, ctx)) as { points: SamplePoint[] }).points;
}

test('positions are weighted by length or area, and uniform within a triangle', async () => {
  for (const input of [line, mesh]) {
    const points = await sample(input);
    const first = points.filter((p) => p.part === 0);
    assert.ok(Math.abs(first.length / points.length - 0.25) < 0.03);
    const meanX = first.reduce((sum, p) => sum + p.x, 0) / first.length;
    assert.ok(Math.abs(meanX - (input === line ? 1 / 2 : 1 / 3)) < 0.035);
    for (const p of points) {
      assert.ok(p.x >= 0 && p.y >= 0 && p.z >= 0);
      if (input === line) assert.ok(p.z === 0 && (p.part ? p.x === 1 && p.y <= 3 : p.y === 0 && p.x <= 1));
      else assert.ok(p.part ? p.y === 0 && p.x + p.z / 3 <= 1 : p.z === 0 && p.x + p.y <= 1);
    }
  }
});

test('points keep their indices through paging, repeat visits, growth and transforms', async () => {
  const source = kindPath({ kind: 'star', sides: 5 }, 50, 40);
  for (const input of [{ ...line, source }, mesh]) {
    const points = await sample({ ...input, count: 32 });
    assert.deepEqual(await sample({ ...input, offset: 12, count: 4 }), points.slice(12, 16));
    assert.notDeepEqual(await sample({ ...input, seed: 1, count: 32 }), points);
    const matrix = [0, 0, 2, 10, 0, -3, 0, 20, -1, 0, 0, 5];
    assert.deepEqual(
      await sample({ ...input, count: 32, matrix }),
      points.map(({ index, part, x, y, z }) => ({ index, part, x: 2 * z + 10, y: 20 - 3 * y, z: 5 - x })),
    );
    assert.deepEqual((await sample(input)).slice(0, 32), points);
  }
});

test('OBJ position indices accept relative offsets, UVs and normals, ignoring external material references', async () => {
  const source = 'mtllib never-read.mtl\no gem\nv 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 3\nvt 0 1\nvn 0 0 1\ns off\nf -4/1/1 -3/1/1 -2/1/1\nf 1//1 2//1 4//1 # sides';
  assert.deepEqual(await sample({ ...mesh, source, count: 16 }), await sample({ ...mesh, count: 16 }));
});

test('unsupported geometry and invalid requests fail without returning partial points', async () => {
  for (const source of ['M0 0 Q0 1 1 1', 'M0 0 L1 Infinity', 'M0 0 L0 0', 'M0 0', 'M0 0 L1 1 Z L2 2'])
    await assert.rejects(sample({ ...line, source }), /Expected|Degenerate|Empty/);
  for (const face of ['f 1 2 3 4', 'f 1 2 5', 'f 1 2 0', 'f -7 1 2', 'f 1/ 2 3', 'f 1 2 2', 'l 1 2'])
    await assert.rejects(sample({ ...mesh, source: mesh.source + '\n' + face }), /OBJ line|Degenerate/);
  for (const bad of [{ count: 10001 }, { seed: -1 }, { offset: 0.5 }, { matrix: [1, 2, 3] }, { source: 'a'.repeat(1048577) }])
    await assert.rejects(sample({ ...mesh, ...bad }), /invalid input/);
  await assert.rejects(sample({ ...line, matrix: [0, 0, 0, 0, 0, Number.MAX_VALUE, 0, 0, 0, 0, 1, 0] }), /overflow/);
});

test('a point can drive editable TSX motion through the same operations as the Studio', async () => {
  const file = 'compositions/layers.tsx';
  fs.copyFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), path.join(dir, file));
  const [start] = await sample({ ...line, offset: 7, count: 1 });
  const [end] = await sample({ ...mesh, offset: start.index, count: 1, matrix: [120, 0, 0, 40, 0, -120, 0, 0, 0, 0, 120, 0] });
  const value = '{[{ at: 0, value: ' + start.x + ' }, { at: 1, value: ' + end.x + ' }]}';
  await registry.run('set_tsx_attr', { path: file, element: 'badge', attr: 'x', value }, ctx);
  const { tree } = (await registry.run('read_tsx', { path: file }, ctx)) as { tree: TsxTree };
  const keys = valueOf(tree.root[0].children.find((c) => c.id === 'badge')!.attrs.x);
  assert.equal(keys.kind, 'keys');
  assert.equal(valueAt(keys.stops, 1), end.x);
  assert.equal(valueAt(keys.stops, 0), start.x);
  assert.ok(Math.abs(valueAt(keys.stops, 0.5) - (start.x + end.x) / 2) < 1e-6);
});
