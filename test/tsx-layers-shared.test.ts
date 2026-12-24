// Several layers picked (studio/features/tsx-layers.ts, issue 1243): the transform they share, 混合 where it differs, and
// what a drag or a number typed writes, checked on the layers fixture (badge, title, dots); then every other value
// several captions share (#2438): their size, colour, switches and words, each their own and never their text or time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseTsx } from '../ops/tsx-parse.ts';
import { addSets, fixedSets, setSets, sharedFixed, sharedNumbers, sharedTransform } from '../studio/features/tsx-layers.ts';
import { findLayer, layerAt } from '../studio/features/tsx-pick.ts';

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

const captions = parseTsx(`export default (
  <Composition id="subs" timeline="tracks" width={1280} height={720} fps={30} duration={9}>
    <Track id="subs">
      <Text id="c1" text="One" x={640} y={640} size={48} color="{md.sys.color.on-surface}" align="center" font="Inter" italic={false} start={0} duration={2} />
      <Text id="c2" text="Two" x={640} y={640} size={64} color="#ffd400" align="center" font="Inter" italic={true} start={2} duration={2} />
      <Text id="c3" text="Three" x={640} y={640} size={48} color={(t) => t > 1 ? '#fff' : '#000'} align="left" font="Inter" start={4} duration={2} />
    </Track>
  </Composition>
);`);
const texts = (...ids: string[]) => ids.map((id) => findLayer(captions, id)!);

test('captions share every plain value they all write, 混合 where they differ, never their text or time', () => {
  const two = texts('c1', 'c2');
  assert.deepEqual(
    sharedNumbers(two).map((x) => [x.attr, x.same]),
    [
      ['x', true],
      ['y', true],
      ['size', false],
    ],
  );
  assert.deepEqual(
    sharedFixed(captions, two).map((x) => [x.attr, x.kind, x.same]),
    [
      ['align', 'text', true],
      ['color', 'color', false],
      ['font', 'text', true],
      ['italic', 'switch', false],
    ],
  );
  // a colour written as an expression in one of them has no single value, and a switch one does not write is not shared
  assert.deepEqual(
    sharedFixed(captions, texts('c1', 'c2', 'c3')).map((x) => [x.attr, x.same]),
    [
      ['align', false],
      ['font', true],
    ],
  );
});

test('a colour, a switch or a word picked sets each caption to it, leaving out those already there', () => {
  const [align, color, , italic] = sharedFixed(captions, texts('c1', 'c2'));
  assert.deepEqual(fixedSets(color!, '#ffd400'), [{ element: 'c1', attr: 'color', value: '"#ffd400"' }]);
  assert.deepEqual(fixedSets(italic!, true), [{ element: 'c1', attr: 'italic', value: '{true}' }]);
  assert.deepEqual(fixedSets(align!, 'center'), []);
});
