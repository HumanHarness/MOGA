// Which composition the UI budget goes on from (scripts/ui-perf/opened.ts, issue #2413): said by the preview's tab, not
// by whether the engine has drawn its first frame yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openedIn, openedInEngine } from '../scripts/ui-perf/opened.ts';

const TSX = ['tab-column', 'tab-column-tabs', 'tab-strip', 'tab-tsx-compositions/moga-promo.tsx', 'tab-name-tsx-compositions/moga-promo.tsx'];
const JSON_TAB = ['tab-context', 'tab-column', 'tab-strip', 'tab-composition-moga-promo', 'tab-name-composition-moga-promo'];
const look = (testIDs: () => string[], drawn: () => boolean) => ({
  testIDs: async () => testIDs(),
  drawn: async () => drawn(),
  why: async () => 'left in JSON, as it could not be converted: no library',
});

test('the tab says which composition opened, and in which format', () => {
  assert.deepEqual(openedIn(TSX), { kind: 'tsx', composition: 'moga-promo' });
  assert.deepEqual(openedIn(JSON_TAB), { kind: 'json', composition: 'moga-promo' });
  assert.equal(openedIn(['tab-column', 'tab-strip', 'tab-name-composition-x']), null);
});

test('a page ready before the tab and the engine’s first frame is waited for, not taken for one in JSON', async () => {
  let asked = 0;
  let drawn = 0;
  const opened = await openedInEngine(
    look(
      () => (++asked < 3 ? ['tab-column'] : TSX),
      () => ++drawn > 3,
    ),
    { limit: 5000, pause: 1 },
  );
  assert.equal(opened, 'moga-promo');
  assert.equal(drawn, 4);
});

test('a composition left in JSON fails at once with what the log says', async () => {
  await assert.rejects(
    openedInEngine(
      look(
        () => JSON_TAB,
        () => false,
      ),
      { limit: 60_000 },
    ),
    /opened moga-promo still in JSON, not converted to TSX: left in JSON, as it could not be converted: no library/,
  );
});

test('a wait that ends says which case it was', async () => {
  const none = look(
    () => [],
    () => false,
  );
  await assert.rejects(openedInEngine(none, { limit: 5, pause: 1 }), /shows no composition's tab/);
  const late = look(
    () => TSX,
    () => false,
  );
  await assert.rejects(openedInEngine(late, { limit: 5, pause: 1 }), /opened moga-promo in TSX, and the engine's page has not drawn it/);
});
