// Plans (hub/plans.ts, docs/decisions/hub.md#plans): what a person or an organization may keep and on how many devices
// its projects are edited at once; a trial, storage bought for a while, and a room turning away one device too many.
import assert from 'node:assert/strict';
import test from 'node:test';
import { deviceRoom, orgQuota, personPlan } from '../hub/plans.ts';
import { SpaceCore } from '../hub/space.ts';
import { DatabaseSync } from 'node:sqlite';

const GB = 1024 ** 3;
const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

test('a new account tries Plus for 14 days, then is on Free', () => {
  const db = new DatabaseSync(':memory:');
  const core = new SpaceCore({ all: (q, ...a) => db.prepare(q).all(...(a as never[])) as Record<string, unknown>[], tx: (fn) => fn() });
  core.answer({ op: 'login', hash: 'h' });
  const r = core.answer({ op: 'plan' }).plan!;
  assert.deepEqual([personPlan(r).plan, personPlan(r).quota, personPlan(r).devices], ['plus', 10 * GB, 3]);
  assert.ok(r.trial! > at(13) && r.trial! < at(15));
  // a second sign-in does not start it again
  core.answer({ op: 'login', hash: 'h2' });
  assert.equal(core.answer({ op: 'plan' }).plan!.trial, r.trial);
  assert.deepEqual(personPlan(r, at(15)), { plan: 'free', trial: null, until: null, quota: 1 * GB, devices: 1 });
});

test('a paid plan holds until it ends; storage bought for a while stacks on it, then goes', () => {
  const r = { plan: 'pro', until: at(30), trial: null, grants: [{ bytes: 100 * GB, until: at(10) }] };
  assert.deepEqual([personPlan(r).plan, personPlan(r).quota, personPlan(r).devices], ['pro', 200 * GB, 5]);
  assert.equal(personPlan(r, at(11)).quota, 100 * GB, 'the add-on ended');
  assert.equal(personPlan(r, at(31)).plan, 'free', 'the plan ended');
  assert.equal(personPlan({ plan: 'studio', until: null, trial: null, grants: [] }).devices, 10);
});

test('an organization keeps its seats’ storage, pooled; none is free', () => {
  const o = { name: 'A', owner: 'u', created: '', quota: null };
  assert.equal(orgQuota({ ...o, seats: 0, plan: null }), 0);
  assert.equal(orgQuota({ ...o, seats: 4, plan: 'team' }), 200 * GB);
  assert.equal(orgQuota({ ...o, seats: 20, plan: 'enterprise', grants: [{ bytes: 1024 * GB, until: at(90) }] }), (4000 + 1024) * GB);
  assert.equal(orgQuota({ ...o, seats: 4, plan: 'team', quota: 7 }), 7, "MOGA's own setting wins");
});

test('a room lets in devices up to the plan’s, counting a device once however many copies it has', () => {
  assert.equal(deviceRoom([], 'a', 1), true);
  assert.equal(deviceRoom(['a'], 'b', 1), false, 'Free: one device');
  assert.equal(deviceRoom(['a', 'a'], 'a', 1), true, 'the same device again');
  assert.equal(deviceRoom(['a', 'b'], 'c', 3), true);
  assert.equal(deviceRoom(['a', 'b', 'c'], 'd', 3), false);
  assert.equal(deviceRoom(['a', 'b', 'c'], 'd', null), true, "MOGA's own: no limit");
});
