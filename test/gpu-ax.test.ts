import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { classify, compare, run, validateDraw } from '../engine/ax/verify.ts';

test('GPU verification compares every RGBA channel and separates pixel errors from work warnings', () => {
  const a = new PNG({ width: 2, height: 2 });
  const b = new PNG({ width: 2, height: 2 });
  a.data.fill(0);
  b.data.fill(0);
  const equal = compare(a, b);
  assert.deepEqual(equal, { changed: 0, over1: 0, worst: 0, first: null });
  assert.equal(classify(equal, 0, 0), 'pass');
  assert.equal(classify(equal, 10, 19), 'pass');
  assert.equal(classify(equal, 10, 20), 'warning');
  b.data[11] = 1;
  assert.equal(classify(compare(a, b), 10, 20), 'mismatch');
  b.data[12] = 7;
  b.data[14] = 3;
  assert.deepEqual(compare(a, b), { changed: 2, over1: 1, worst: 7, first: [0, 1] });
  assert.throws(() => compare(a, new PNG({ width: 1, height: 4 })), /sizes differ/);
});

test('GPU verification requires a complete observed history, including the warmup frames', () => {
  const work = {
    passes: 1,
    clearPixels: 0,
    loadPixels: 0,
    storePixels: 4,
    textureCount: 1,
    textureBytes: 32,
    allocations: 1,
    reuses: 0,
    mipChains: 0,
    mipLevels: 0,
    mipBindings: 0,
  };
  const frame = { n: 1, items: 1, work };
  const report = { size: [2, 2] as [number, number], adapter: { name: 'test', backend: 'test' }, frames: [frame, { ...frame, n: 2 }] };
  assert.equal(validateDraw(report, 1, 2).n, 2);
  assert.throws(() => validateDraw(report, 0, 2), /Incomplete/);
  assert.throws(() => validateDraw(report, 0, 1), /Unexpected/);
  frame.items = 0;
  assert.throws(() => validateDraw(report, 1, 2), /empty/);
  frame.items = 1;
  work.allocations = 0;
  assert.throws(() => validateDraw(report, 1, 2), /Invalid frame work/);
  work.allocations = 1;
  Reflect.deleteProperty(frame, 'work');
  assert.throws(() => validateDraw(report, 1, 2), /observe/);
});

test('GPU verification rejects ambiguous or unbounded searches before starting the engine', async () => {
  for (const args of [
    ['--seed', '0.1'],
    ['--count', '0'],
    ['--budget', '129'],
    ['--index', '128'],
  ]) {
    await assert.rejects(run(args), /integer/);
  }
  await assert.rejects(run(['--index', '1', '--count', '1']), /Choose/);
  await assert.rejects(run(['--replay', 'missing', '--seed', '0']), /Replay/);
});
