// An import's job is a state machine (studio/features/import-job.ts): a late event cannot move a job that ended back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JOB, moveJob, over } from '../studio/features/import-job.ts';

test('a job goes forward only, and an ended one stays ended', () => {
  assert.equal(moveJob('a.mp4', 'waiting', 'downloading'), 'downloading');
  assert.equal(moveJob('a.mp4', 'downloading', 'downloading'), 'downloading', 'a progress tick is no move');
  assert.equal(moveJob('a.mp4', 'downloading', 'retrying'), 'retrying');
  assert.equal(moveJob('a.mp4', 'retrying', 'saving'), 'saving');
  assert.throws(() => moveJob('a.mp4', 'done', 'saving'), /import job \(a\.mp4\): cannot go from done to saving/, "a download's late done");
  assert.throws(() => moveJob('a.mp4', 'cancelled', 'downloading'), /cannot go from cancelled to downloading/);
  assert.equal(moveJob('a.mp4', 'failed', 'downloading'), 'downloading', 'a retry starts it again');
  assert.deepEqual(
    Object.entries(JOB)
      .filter(([, to]) => !to.length)
      .map(([s]) => s),
    ['done', 'cancelled'],
  );
  assert.ok(over('done') && over('cancelled') && !over('failed'), 'a failure waits on its retry');
});

test('the operation can finish between progress samples, even during a pause or retry', () => {
  for (const state of ['queued', 'retrying'] as const) {
    assert.equal(moveJob('fast.mp4', state, 'done'), 'done');
    assert.throws(() => moveJob('fast.mp4', 'done', state));
  }
});
