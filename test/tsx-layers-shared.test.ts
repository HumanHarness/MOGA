// Several layers picked (studio/features/tsx-layers.ts, issue 1243): the transform they share, 混合 where it differs, and
// what a drag or a number typed writes, checked on the layers fixture (badge, title, dots).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseTsx } from '../ops/tsx-parse.ts';
import { addSets, setSets, sharedTransform } from '../studio/features/tsx-layers.ts';
import { layerAt } from '../studio/features/tsx-pick.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const tree = parseTsx(fs.readFileSync(path.join(REPO, 'engine/fixture/source/layers.tsx'), 'utf8'));
const layers = (...ids: string[]) => ids.map((id) => layerAt(tree, id)!);

test('two layers share x and y: y is the same, x is mixed; rotate and opacity are not plain numbers in both', () => {
  const s = sharedTransform(layers('badge', 'title'));
  assert.deepEqual(
    s.map((x) => [x.attr, x.same, x.values.map((v) => v.n)]),
    [
      ['x', false, [420, 860]],
      ['y', true, [360, 360]],
    ],
  );
});

test('three layers: y differs too', () => {
  const s = sharedTransform(layers('badge', 'title', 'dots'));
  assert.deepEqual(
    s.map((x) => [x.attr, x.same]),
    [
      ['x', false],
      ['y', false],
    ],
  );
});

test('a drag adds the same amount to each, in one list; 0 writes nothing', () => {
  const y = sharedTransform(layers('badge', 'title', 'dots')).find((x) => x.attr === 'y')!;
  assert.deepEqual(addSets(y, 12.5), [
    { element: 'badge', attr: 'y', value: '{372.5}' },
    { element: 'title', attr: 'y', value: '{372.5}' },
    { element: 'dots', attr: 'y', value: '{612.5}' },
  ]);
  assert.deepEqual(addSets(y, 0), []);
});

test('a number typed sets each to it, leaving out those already there', () => {
  const y = sharedTransform(layers('badge', 'title', 'dots')).find((x) => x.attr === 'y')!;
  assert.deepEqual(setSets(y, 600), [
    { element: 'badge', attr: 'y', value: '{600}' },
    { element: 'title', attr: 'y', value: '{600}' },
  ]);
});
