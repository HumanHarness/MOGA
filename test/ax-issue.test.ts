import test from 'node:test';
import assert from 'node:assert/strict';
import { type Event, isStale, readClaim, STALE_CLAIMED_MS, STALE_WAITING_MS } from '../scripts/ax-issue.ts';

const at = (h: number) => new Date(Date.UTC(2026, 11, 13) + h * 3_600_000).toISOString();
const say = (h: number, body: string): Event => ({
  kind: 'comment',
  at: at(h),
  body,
});

test('the first claim holds the issue, and a claim that lands after it is void', () => {
  const c = readClaim([say(0, 'Claimed by thread: 做网页端\n\n---\n_footer_'), say(0.01, 'Claimed by thread: Other')]);
  assert.equal(c.holder, '做网页端');
  assert.equal(c.since, at(0));
  assert.deepEqual(c.void, ['Other']);
});

test('only the holder releases it, and then anyone may claim it', () => {
  const c = readClaim([
    say(0, 'Claimed by thread: A'),
    say(1, 'Released by thread: B\nWhy: not mine'),
    say(2, 'Released by thread: A\nWhy: moved\nLeft: branch x'),
    say(3, 'Claimed by thread: B'),
  ]);
  assert.equal(c.holder, 'B');
});

test('a release that names the next thread keeps the issue for it for a day', () => {
  const handoff = [say(0, 'Claimed by thread: A'), say(1, 'Released by thread: A\nWhy: needs a Mac\nLeft: all but the Mac run\nNext: Mac thread')];
  assert.equal(readClaim([...handoff, say(2, 'Claimed by thread: C')]).holder, null);
  assert.equal(readClaim([...handoff, say(2, 'Claimed by thread: mac THREAD')]).holder, 'mac THREAD');
  assert.equal(readClaim([...handoff, say(26, 'Claimed by thread: C')]).holder, 'C');
});

test('the holder’s comments and PRs keep the claim fresh; others’ do not', () => {
  const c = readClaim([
    say(0, 'Claimed by thread: A'),
    say(5, 'Update from thread: B\nsomething'),
    say(10, 'Blocked by thread: A\nWaiting on: #12'),
    { kind: 'pr', at: at(20), number: 3, state: 'open', title: 'x' },
  ]);
  assert.equal(c.lastActivity, at(20));
});

test('a claim goes stale after 72 hours of quiet, or 14 days while it waits', () => {
  const c = readClaim([say(0, 'Claimed by thread: A')]);
  const t0 = Date.parse(at(0));
  assert.equal(isStale(c, ['status:claimed'], t0 + STALE_CLAIMED_MS), false);
  assert.equal(isStale(c, ['status:claimed'], t0 + STALE_CLAIMED_MS + 1), true);
  assert.equal(isStale(c, ['status:blocked'], t0 + STALE_CLAIMED_MS + 1), false);
  assert.equal(isStale(c, ['status:in-review'], t0 + STALE_WAITING_MS + 1), true);
});

test('of two threads that take over the same stale claim, the first holds the issue and the second is void', () => {
  const race = [say(0, 'Claimed by thread: A'), say(100, 'Taken over by thread: B\nFrom: A'), say(100.01, 'Taken over by thread: C\nFrom: A')];
  const c = readClaim(race);
  assert.equal(c.holder, 'B');
  assert.equal(c.lastActivity, at(100));
  assert.deepEqual(c.void, ['C']);
  // the loser backs off without freeing the winner's claim, and may take it over later, once it names the winner
  const later = [...race, say(100.02, 'Released by thread: C\nWhy: lost the takeover race')];
  assert.equal(readClaim(later).holder, 'B');
  assert.equal(readClaim([...later, say(200, 'Taken over by thread: C\nFrom: B')]).holder, 'C');
});

test('a takeover that names no holder, or lands after the holder released, takes nothing', () => {
  assert.equal(readClaim([say(0, 'Claimed by thread: A'), say(100, 'Taken over by thread: B')]).holder, 'A');
  const handedOn = [say(0, 'Claimed by thread: A'), say(100, 'Released by thread: A\nNext: D'), say(100.01, 'Taken over by thread: B\nFrom: A')];
  assert.equal(readClaim(handedOn).holder, null);
  assert.equal(readClaim([...handedOn, say(101, 'Claimed by thread: D')]).holder, 'D');
});

test('a takeover replaces the holder, and a reopen voids every claim', () => {
  const taken = readClaim([say(0, 'Claimed by thread: A'), say(100, 'Taken over by thread: B\nFrom: A')]);
  assert.equal(taken.holder, 'B');
  const reopened = readClaim([say(0, 'Claimed by thread: A'), { kind: 'closed', at: at(1) }, { kind: 'reopened', at: at(2) }]);
  assert.equal(reopened.holder, null);
});
