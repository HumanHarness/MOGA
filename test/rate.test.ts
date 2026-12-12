// Frame rates as fractions (core/rate.ts, docs/decisions/media.md#ticks): 29.97 means 30000/1001.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exactFps, fpsLabel, nearestFrame, rateArg, rateOf } from '../core/rate.ts';
import { compile } from '../core/core.ts';

test('a decimal near a standard rate means that rate, anything else itself', () => {
  assert.deepEqual(rateOf(29.97), { num: 30000, den: 1001 });
  assert.deepEqual(rateOf(23.976), { num: 24000, den: 1001 });
  assert.deepEqual(rateOf(59.94), { num: 60000, den: 1001 });
  assert.deepEqual(rateOf(30), { num: 30, den: 1 });
  assert.deepEqual(rateOf(12.5), { num: 25, den: 2 });
  assert.equal(rateArg(29.97), '30000/1001');
  assert.equal(rateArg(exactFps(29.97)), '30000/1001');
  assert.equal(rateArg(25), '25');
  assert.equal(fpsLabel(exactFps(23.976)), '23.976');
});

test('a frame exactly halfway between two stills rounds away from zero, with no float error', () => {
  // frame 49 of a 24 fps clip in time base 1/12288 (ffmpeg's mp4 muxer) is still 122.5 at 60 fps
  assert.equal(nearestFrame(49 * 512, { num: 1, den: 12288 }, 60), 123);
  assert.equal(nearestFrame(48 * 512, { num: 1, den: 12288 }, 60), 120);
  // an hour of 29.97 footage in time base 1/30000 lands on its own frame number every time
  for (const n of [0, 1, 1799, 107_892, 107_999]) assert.equal(nearestFrame(n * 1001, { num: 1, den: 30000 }, 29.97), n);
});

test('compile reads 29.97 as 30000/1001, so frame / fps is the true time', () => {
  const c = compile({ version: 2, meta: { fps: 29.97, width: 64, height: 64 }, elements: [] } as never, {});
  assert.equal(c.meta.fps, 30000 / 1001);
});
