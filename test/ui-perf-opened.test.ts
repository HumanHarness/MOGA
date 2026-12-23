// Which composition the UI budget goes on from (scripts/ui-perf/opened.ts, issue #2413): said by the preview's tab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openedIn, openedInTsx } from '../scripts/ui-perf/opened.ts';

const TSX = ['tab-column', 'tab-column-tabs', 'tab-strip', 'tab-tsx-compositions/moga-promo.tsx', 'tab-name-tsx-compositions/moga-promo.tsx'];
const JSON_TAB = ['tab-context', 'tab-column', 'tab-strip', 'tab-composition-moga-promo', 'tab-name-composition-moga-promo'];
const look = (testIDs: () => string[]) => ({
  testIDs: async () => testIDs(),
  why: async () => 'left in JSON, as it could not be converted: no library',
});

test('the tab says which composition opened, and in which format', () => {
  assert.deepEqual(openedIn(TSX), { kind: 'tsx', composition: 'moga-promo' });
  assert.deepEqual(openedIn(JSON_TAB), { kind: 'json', composition: 'moga-promo' });
  assert.equal(openedIn(['tab-column', 'tab-strip', 'tab-name-composition-x']), null);
});

test('a page ready before the tab is waited for, not taken for one in JSON', async () => {
  let asked = 0;
  const opened = await openedInTsx(
    look(() => (++asked < 3 ? ['tab-column'] : TSX)),
    { limit: 5000, pause: 1 },
  );
  assert.equal(opened, 'moga-promo');
  assert.equal(asked, 3);
});

test('a composition left in JSON fails at once with what the log says', async () => {
  await assert.rejects(
    openedInTsx(
      look(() => JSON_TAB),
      { limit: 60_000 },
    ),
    /opened moga-promo still in JSON, not converted to TSX: left in JSON, as it could not be converted: no library/,
  );
});

test('a wait that ends says no tab came', async () => {
  await assert.rejects(
    openedInTsx(
      look(() => []),
      { limit: 5, pause: 1 },
    ),
    /shows no composition's tab/,
  );
});
