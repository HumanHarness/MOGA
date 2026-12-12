// A keyframe's shape on the key rows (core/key-shape.ts), as After Effects draws them: linear a diamond, an ease a
// rounded diamond, hold a square, smooth a circle; a keyframe shows the curve into it, a first one the curve out of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { easeShape, keyShape } from '../core/key-shape.ts';

test('each kind of ease has its keyframe shape', () => {
  assert.equal(easeShape('linear'), 'linear');
  assert.equal(easeShape([0.3, 0.3, 0.7, 0.7]), 'linear');
  assert.equal(easeShape([0.2, 0, 0, 1]), 'eased');
  assert.equal(easeShape('outCubic'), 'eased');
  assert.equal(easeShape('{md.sys.motion.spring.standard.spatial.default}'), 'eased');
  assert.equal(easeShape('hold'), 'hold');
  assert.equal(easeShape('smooth'), 'smooth');
  assert.equal(easeShape(undefined), null);
});

test('a keyframe shows the curve into it; the first the curve out; a lone one a diamond', () => {
  const stops = [{}, { ease: 'hold' }, { ease: [0.2, 0, 0, 1] }];
  assert.deepEqual(
    stops.map((_, i) => keyShape(stops, i)),
    ['hold', 'hold', 'eased'],
  );
  assert.equal(keyShape([{}], 0), 'linear');
});
