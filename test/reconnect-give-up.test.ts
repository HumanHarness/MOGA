import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LINK_GIVE_UP_MS, offlineFrom, pauses } from '../ops/live-sync.ts';

test('live sync stops asking the room after LINK_GIVE_UP_MS offline, and 重新连接 gives it that long again', () => {
  let since: number | null = null;
  since = offlineFrom(since, 'offline', 1000);
  // the tries in between (connecting, offline again) keep the first offline
  since = offlineFrom(since, 'connecting', 5000);
  since = offlineFrom(since, 'offline', 9000);
  assert.equal(since, 1000);
  assert.equal(pauses(since, undefined, 1000 + LINK_GIVE_UP_MS - 1), false);
  assert.equal(pauses(since, undefined, 1000 + LINK_GIVE_UP_MS), true);
  // reconnected by hand: a fresh stretch from then
  const resumed = 1000 + LINK_GIVE_UP_MS;
  assert.equal(pauses(since, resumed, resumed + 60_000), false);
  assert.equal(pauses(since, resumed, resumed + LINK_GIVE_UP_MS), true);
  // live again: nothing to give up on
  assert.equal(offlineFrom(since, 'live', 2e6), null);
  assert.equal(pauses(null, undefined, 9e12), false);
});
