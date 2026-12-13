// A keyframe's shape on the key rows (core/key-shape.ts), as After Effects draws them: a left half for how the value
// moves into it and a right half for how it moves out, each linear, eased (the curve flat at that end), hold or smooth.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { easeEnds, keyShape } from '../core/key-shape.ts';

test("each end of a segment's curve is linear, eased, hold or smooth", () => {
  assert.deepEqual(easeEnds('linear'), { start: 'linear', end: 'linear' });
  assert.deepEqual(easeEnds([0.3, 0.3, 0.7, 0.7]), { start: 'linear', end: 'linear' });
  // ease-in: slow out of the keyframe before, at speed into the next; ease-out the other way round
  assert.deepEqual(easeEnds([0.42, 0, 1, 1]), { start: 'eased', end: 'linear' });
  assert.deepEqual(easeEnds([0, 0, 0.58, 1]), { start: 'linear', end: 'eased' });
  assert.deepEqual(easeEnds([0.42, 0, 0.58, 1]), { start: 'eased', end: 'eased' });
  assert.deepEqual(easeEnds('outCubic'), { start: 'linear', end: 'eased' });
  assert.deepEqual(easeEnds('{md.sys.motion.spring.standard.spatial.default}'), { start: 'eased', end: 'eased' });
  assert.deepEqual(easeEnds(undefined), { start: 'eased', end: 'eased' });
  assert.deepEqual(easeEnds('hold'), { start: 'hold', end: 'hold' });
  assert.deepEqual(easeEnds('smooth'), { start: 'smooth', end: 'smooth' });
});

test('a keyframe: left half the curve into it, right half the curve out; one curve shapes both ends; a lone one a diamond', () => {
  const stops = [{}, { ease: 'linear' }, { ease: [0.42, 0, 1, 1] }, { ease: 'hold' }];
  assert.deepEqual(
    stops.map((_, i) => keyShape(stops, i)),
    [
      { in: 'linear', out: 'linear' },
      { in: 'linear', out: 'eased' },
      { in: 'linear', out: 'hold' },
      { in: 'hold', out: 'hold' },
    ],
  );
  assert.deepEqual(keyShape([{}], 0), { in: 'linear', out: 'linear' });
});
