// The transform a TSX layer shows (studio/features/tsx-transform-3d.ts, issue 1637): flat, x/y and one rotation; in
// depth, x/y/z and rotation X/Y/Z, as After Effects' Transform turns 3D.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTsx } from '../ops/tsx-parse.ts';
import { inDepth, transformOf } from '../studio/features/tsx-transform-3d.ts';

const tree = (camera: string) =>
  parseTsx(`export default (
  <Composition id="film" width={1440} height={720} fps={30} duration={8}>
    ${camera}
    <Rect id="card" w={200} h={100} x={300} y={200} rotateY={30} fill="#f5a524" />
    <Text id="caption" text="Hi" x={10} y={20} fixed />
    <Null id="rig" x={720} y={360} />
  </Composition>
);
`);
const el = (t: ReturnType<typeof tree>, id: string) => t.root[0]!.children.find((e) => e.id === id)!;
const names = (pairs: [string, string][]) => pairs.map(([n]) => n);

test('a layer shows x, y and one rotation flat, and x, y, z, a depth scale and rotation X, Y and Z in depth', () => {
  const flat = tree('');
  assert.equal(inDepth(flat, el(flat, 'card')), false);
  assert.deepEqual(names(transformOf(flat, el(flat, 'card'))), ['x', 'y', 'scale', 'rotate', 'opacity']);
  const deep = tree('<Camera id="cam" x={720} y={360} lens="50mm" />');
  assert.equal(inDepth(deep, el(deep, 'card')), true);
  assert.deepEqual(transformOf(deep, el(deep, 'card')), [
    ['x', '{300}'],
    ['y', '{200}'],
    ['z', '{0}'],
    ['originZ', '{0}'],
    ['scale', '{1}'],
    ['scaleZ', '{1}'],
    ['rotateX', '{0}'],
    ['rotateY', '{30}'],
    ['rotate', '{0}'],
    ['opacity', '{1}'],
  ]);
  // a fixed layer stays flat under the camera
  assert.equal(inDepth(deep, el(deep, 'caption')), false);
  assert.deepEqual(names(transformOf(deep, el(deep, 'rig'))), ['x', 'y', 'z', 'scale', 'scaleZ', 'rotateX', 'rotateY', 'rotate']);
});

test('a camera shows where its eye is (lens in front of life size), how it turns and its lens', () => {
  const deep = tree('<Camera id="cam" x={720} y={360} lens="50mm" />');
  assert.deepEqual(transformOf(deep, el(deep, 'cam')), [
    ['x', '{720}'],
    ['y', '{360}'],
    ['z', '{2000}'],
    ['rotateX', '{0}'],
    ['rotateY', '{0}'],
    ['roll', '{0}'],
    ['lens', '"50mm"'],
    ['focusDistance', '{2000}'],
    ['aperture', '{0}'],
    ['zoom', '{1}'],
    ['shutter', '{0}'],
  ]);
});
