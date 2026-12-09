import assert from 'node:assert/strict';
import { test } from 'node:test';
import { overage, overBudget, PRICES, type Usage } from '../scripts/infra-cost.ts';

const none = Object.fromEntries(Object.keys(PRICES).map((k) => [k, 0])) as Usage;

test('a month within what the plan includes costs nothing over it; requests past 10M cost $0.30 a million', () => {
  assert.equal(overage({ ...none, workerRequests: 10e6 }), 0);
  assert.ok(Math.abs(overage({ ...none, workerRequests: 70e6 }) - 18) < 1e-9);
});

test('a day over a line of its budget is named with the numbers, per product and per Worker', () => {
  const b = { perDay: { workerRequests: 1e6 }, perScriptRequestsPerDay: { '*': 50_000, 'moga-web': 50_000 } };
  assert.deepEqual(overBudget('2026-12-08', { ...none, workerRequests: 500_000 }, { 'moga-web': 20_000, other: 10 }, b), []);
  assert.deepEqual(overBudget('2026-12-08', { ...none, workerRequests: 63.83e6 }, { 'moga-web': 63.06e6, 'moga-hub': 60_000 }, b), [
    '2026-12-08 workerRequests: 63.83M > budget 1.00M',
    '2026-12-08 moga-web: 63.06M requests > budget 50.0k',
    '2026-12-08 moga-hub: 60.0k requests > budget 50.0k',
  ]);
});
