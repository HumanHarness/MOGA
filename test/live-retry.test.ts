import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RETRY_MAX, retryWait } from '../studio/features/live-retry.ts';

test('an event stream that will not open is asked for later and later, never once a second for good', () => {
  assert.equal(retryWait(0), 1000);
  assert.deepEqual([1, 2, 3, 4].map(retryWait), [1000, 2000, 4000, 8000]);
  assert.equal(retryWait(30), RETRY_MAX);
  // an hour of a stream that never opens: a few dozen requests, not 3,600
  let t = 0;
  let n = 0;
  for (let f = 1; t < 3_600_000; f++, n++) t += retryWait(f);
  assert.ok(n < 25, `${n} requests in an hour`);
});
