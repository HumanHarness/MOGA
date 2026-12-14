import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { checkSample, climb, neighbors, run, summary } from '../engine/ax/climb.ts';

function observation() {
  const adapter = { type: 'IntegratedGpu', name: 'Example', driver: 'test', backend: 'Metal' };
  const work = {
    passes: 61,
    clearPixels: 100,
    loadPixels: 100,
    storePixels: 200,
    textureCount: 2,
    textureBytes: 8000,
    allocations: 2,
    reuses: 0,
    mipChains: 0,
    mipLevels: 0,
    mipBindings: 0,
  };
  return {
    adapter,
    size: [3840, 2160] as [number, number],
    framesPerSecond: 50,
    axLayout: 125,
    axTimedFrames: 6,
    frames: [0, 1].map((n) => ({ n, items: 62, work })),
  };
}

test('GPU hill climbing rejects software, incomplete work, adapter changes and an ignored layout', () => {
  const report = observation();
  assert.equal(checkSample(report, 'train', 125), 20);
  assert.throws(() => checkSample({ ...report, axTimedFrames: 5 }, 'train', 125), /Incomplete timed frames/);
  assert.throws(() => checkSample(report, 'train', 125, { ...report.adapter, driver: 'different' }), /Adapter changed/);
  assert.throws(() => checkSample(report, 'train', 100), /layout/);
  assert.throws(() => checkSample(report, 'holdout', 125), /workload/);
  for (const fps of [0, -1, Infinity, NaN]) assert.throws(() => checkSample({ ...report, framesPerSecond: fps }, 'train', 125), /throughput/);
  for (const patch of [{ type: 'Cpu' }, { type: 'VirtualGpu' }, { name: 'llvmpipe' }, { driver: 'SwiftShader' }]) {
    assert.throws(() => checkSample({ ...report, adapter: { ...report.adapter, ...patch } }, 'train', 125), /Hardware GPU/);
  }
  report.frames.pop();
  assert.throws(() => checkSample(report, 'train', 125), /Incomplete/);
});

test('GPU hill climbing accounts for exactly two saved passes per absorbed sibling', () => {
  const report = observation();
  const sample = (batchedLayers: number) => ({
    ...report,
    frames: report.frames.map((f) => ({ ...f, work: { ...f.work, passes: 19, batchedLayers } })),
  });
  assert.equal(checkSample(sample(21), 'train', 125), 20);
  assert.throws(() => checkSample(sample(20), 'train', 125), /workload/);
  assert.throws(() => checkSample(sample(-1), 'train', 125), /Invalid frame work/);
});

type Request = Parameters<Parameters<typeof climb>[2]>[0];
function sample(req: Request) {
  const ms = req.scene === 'holdout' || req.layout <= 100 ? 10 : 8;
  return { ...req, ms, load: 1, loadAfter: 1, clearPixels: [req.layout, req.layout], textureBytes: [8, 8] };
}

test('GPU hill climbing interleaves paired policies and retests the fixed baseline after a move', () => {
  const requests: Request[] = [];
  const result = climb(3, 8, (r) => {
    requests.push(r);
    return sample(r);
  });
  assert.equal(result.status, 'candidate');
  assert.equal(result.layout, 125);
  assert.equal(result.rounds.length, 2);
  assert.deepEqual(neighbors(125, 1), [100, 125, 137, 113]);
  assert.deepEqual(neighbors(150, 2), [100, 150, 144]);
  for (const [step, policies] of [
    [0, [100, 125, 75]],
    [1, [100, 125, 137, 113]],
  ] as const) {
    for (const scene of ['train', 'holdout'])
      for (let trial = 0; trial < 5; trial++) {
        const order = requests.filter((r) => r.scene === scene && r.step === step && r.trial === trial).map((r) => r.layout);
        assert.deepEqual(order.toSorted(), policies.toSorted());
        assert.equal(order[0], policies[trial % policies.length]);
      }
  }
  assert.equal(requests.length, 70);
  const reversed = climb(2, 8, (r) => ({ ...sample(r), ms: r.step === 1 && r.layout === 125 ? 11 : sample(r).ms }));
  assert.equal(reversed.layout, 100);
  assert.equal(reversed.rounds[1].recheck, 'no clear improvement');
});

test('A noisy run, high load, identical work or a holdout regression cannot select a faster-looking budget', () => {
  assert.throws(() => summary([1, 2, 3, 4]), /Invalid trials/);
  assert.deepEqual(summary([5, 3, 1, 2, 4]), { min: 1, median: 3, max: 5, noisy: true });
  const reasons = [
    ['busy', (r: Request) => ({ ...sample(r), load: 9 })],
    ['busy', (r: Request) => ({ ...sample(r), loadAfter: 9 })],
    ['noisy', (r: Request) => ({ ...sample(r), ms: r.trial === 0 ? 13 : sample(r).ms })],
    ['same work', (r: Request) => ({ ...sample(r), clearPixels: [1, 1] })],
    ['holdout regression', (r: Request) => ({ ...sample(r), ms: r.scene === 'holdout' && r.layout === 125 ? 11 : sample(r).ms })],
    ['no clear improvement', (r: Request) => ({ ...sample(r), ms: r.layout === 125 ? 9.9 : 10 })],
  ] as const;
  for (const [reason, measure] of reasons) {
    const result = climb(3, 8, measure);
    assert.equal(result.layout, 100);
    assert.equal(result.rounds.length, 1);
    assert.equal(result.rounds[0].decisions[0].reason, reason);
    assert.equal(result.status, ['busy', 'noisy'].includes(reason) ? 'inconclusive' : 'keep');
  }
  assert.throws(() => climb(1, 8, (r) => ({ ...sample(r), textureBytes: [r.scene === 'holdout' ? r.trial : 8] })), /changed across trials/);
  assert.throws(
    () =>
      climb(1, 8, () => {
        throw new Error('missing PNG');
      }),
    /missing PNG/,
  );
});

test('GPU hill climbing checks bounds and frozen inputs before starting any process', (t) => {
  for (const steps of ['0', '4', 'NaN', '1.5']) assert.throws(() => run(['--steps', steps]), /Expected/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gpu-plan-'));
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }));
  const plan = path.join(dir, 'plan.json');
  fs.writeFileSync(plan, JSON.stringify({ steps: 1, train: 'changed' }));
  assert.throws(() => run(['--replay', plan]), /Plan differs/);
  assert.throws(() => run(['--replay', plan, '--steps', '1']), /Choose/);
});
