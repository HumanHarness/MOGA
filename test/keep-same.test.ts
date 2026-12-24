// The library read again keeps the rows that did not change (studio/keep-same.ts), so a click on one is never lost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepSame } from '../studio/keep-same.ts';

type Row = { name: string; tags: string[] };
const row = (name: string, ...tags: string[]): Row => ({ name, tags });
const key = (r: Row) => r.name;

test('what did not change stays the same object, in the new order; the rest is new', () => {
  const was = [row('a'), row('b', 'x'), row('gone')];
  const now = [row('b', 'x'), row('new'), row('a', 'tagged')];
  const kept = keepSame(was, now, key);
  assert.deepEqual(kept, now);
  assert.equal(kept[0], was[1]);
  assert.equal(kept[1], now[1]);
  assert.equal(kept[2], now[2]);
});
