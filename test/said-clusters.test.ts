// The feedback bar's level of detail (studio/features/said-clusters.ts): icons too close gather into one chip, and a
// narrower window of the bar (zoomed in) spreads them apart again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clusters } from '../studio/features/said-clusters.ts';

const at = (ts: number[], from: number, to: number, width: number) => clusters(ts, (t) => ((t - from) / (to - from)) * width).map((g) => g.items);

test('icons closer than they fit side by side are one cluster; zoomed in, they part', () => {
  // 10 s over 600 px: 2.2 and 2.4 s are 12 px apart, one chip; 5 s stands alone
  assert.deepEqual(at([2.2, 5, 2.4], 0, 10, 600), [[2.2, 2.4], [5]]);
  // 2 s to 3 s over 600 px: 120 px apart, each its own
  assert.deepEqual(at([2.2, 2.4], 2, 3, 600), [[2.2], [2.4]]);
  // the same moment never parts
  assert.deepEqual(at([2.2, 2.2], 2, 3, 600), [[2.2, 2.2]]);
});
