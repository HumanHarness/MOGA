// #2052 follow-ups. A membership a removal could not end at WorkOS keeps its person out (space-orgs.ts
// ending_memberships): inviting that person again finds them by their profile email, however it is written, and a
// membership WorkOS refuses to end lets them back in instead of a second invitation; MOGA's staff retry or clear one
// (POST /v1/admin/orgs/<id>/ending). WorkOS is a stand-in (workos-fake.ts).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, memorySql, r2, serve } from '../hub/local.ts';
import { orgAsk, session, SpaceCore } from '../hub/space.ts';
import { seedPerson } from '../hub/people.ts';
import { fakeWorkos } from './workos-fake.ts';

const fake = await fakeWorkos();
after(() => fake.close());
const env: Env = { DB: d1(), BLOBS: r2(), HUB_ADMIN_TOKEN: 'secret', HUB_ADMIN_ORG: fake.org(), WORKOS_API_KEY: 'sk_test', WORKOS_API: fake.url };
const { server, url } = await serve(env);
after(() => server.close());

const tokenOf = (id: string) => `mh_${id}.${createHash('sha256').update(id).digest('hex')}`;
async function person(id: string, email = `${id}@example.com`) {
  await seedPerson(env, id, id, email);
  await session(env, id, 'login', createHash('sha256').update(tokenOf(id)).digest('hex'));
  return async (path: string, init: { method?: string; body?: unknown } = {}) => {
    const r = await fetch(`${url}${path}`, {
      method: init.method ?? (init.body ? 'POST' : 'GET'),
      headers: { authorization: `Bearer ${tokenOf(id)}` },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    return { status: r.status, body: (await r.json()) as any };
  };
}
/** MOGA's own token: staff. */
async function moga(path: string, body?: unknown) {
  const r = await fetch(`${url}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: 'Bearer secret' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: (await r.json()) as any };
}
const held = async (org: string) => (await orgAsk(env, org, { op: 'ending' })).held ?? [];
const onRoster = async (org: string, user: string) => !!(await orgAsk(env, org, { op: 'member', user })).ok;
const atWorkos = (user: string, org: string) => fake.memberships.filter((m) => m.user_id === user && m.organization_id === org);

/** WorkOS answers every delete of a membership with `status` (0: ends them again). */
function refuseDeletes(status: number) {
  fake.refuse((method, path) => (method === 'DELETE' && path.startsWith('/user_management/organization_memberships/') ? status || undefined : undefined));
}

/** An organization of `owner` with an admin and `them` on it (their profile email `email`), read in from WorkOS. */
async function team(owner: string, them: string, email?: string) {
  const own = await person(owner);
  const org = (await own('/v1/orgs', { body: { name: 'Team' } })).body.id as string;
  await fetch(`${url}/v1/admin/plans/${org}`, { method: 'PUT', headers: { authorization: 'Bearer secret' }, body: JSON.stringify({ plan: 'team', seats: 5 }) });
  fake.join(them, org);
  const they = await person(them, email);
  await they('/v1/me/orgs');
  assert.ok(await onRoster(org, them));
  return { own, they, org };
}

test('inviting again someone whose profile email is written another way still finds the removal WorkOS has not ended', async (t) => {
  const { own, org } = await team('user_eo1', 'user_eh1', '  User_EH1@Example.COM ');
  t.after(() => fake.refuse(null));
  refuseDeletes(503);
  assert.equal((await own(`/v1/orgs/${org}/members/user_eh1`, { method: 'DELETE' })).status, 200);
  assert.equal(atWorkos('user_eh1', org).length, 1, 'left at WorkOS');
  // their old membership is still at WorkOS: an invitation now would give them a second one, so it waits
  const r = await own(`/v1/orgs/${org}/invitations`, { body: { email: 'user_eh1@example.com' } });
  assert.equal(r.status, 503, JSON.stringify(r.body));
  assert.equal(fake.invitations.filter((i) => i.organization_id === org).length, 0, 'no second invitation');
});

test('inviting again someone whose old membership WorkOS refuses to end lets them back in with it, with no second invitation', async (t) => {
  const { own, they, org } = await team('user_eo2', 'user_eh2');
  t.after(() => fake.refuse(null));
  refuseDeletes(403);
  assert.equal((await own(`/v1/orgs/${org}/members/user_eh2`, { method: 'DELETE' })).status, 200);
  const om = atWorkos('user_eh2', org)[0]!.id;
  assert.deepEqual(
    (await held(org)).map((h) => [h.membership, h.refused]),
    [[om, true]],
  );
  assert.equal((await they('/v1/me/orgs')).body.orgs.length, 0, 'kept out meanwhile');
  // the admin wants them back, written in any case: the membership WorkOS still has is theirs again
  const r = await own(`/v1/orgs/${org}/invitations`, { body: { email: 'User_EH2@example.com' } });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.rejoined, 'user_eh2');
  assert.equal(fake.invitations.filter((i) => i.organization_id === org).length, 0, 'no second invitation');
  assert.deepEqual(await held(org), [], 'nothing left to end');
  assert.deepEqual(
    (await they('/v1/me/orgs')).body.orgs.map((o: { id: string; role: string }) => [o.id, o.role]),
    [[org, 'member']],
  );
  assert.equal((await orgAsk(env, org, { op: 'org' })).members?.find((m) => m.user === 'user_eh2')?.membership, om);
  // and a later removal ends it as any other
  fake.refuse(null);
  assert.equal((await own(`/v1/orgs/${org}/members/user_eh2`, { method: 'DELETE' })).status, 200);
  assert.equal(atWorkos('user_eh2', org).length, 0);
});

test("MOGA's staff retry a membership WorkOS refused to end, or clear it and keep its person out", async (t) => {
  const { own, they, org } = await team('user_eo3', 'user_eh3');
  t.after(() => fake.refuse(null));
  refuseDeletes(403);
  assert.equal((await own(`/v1/orgs/${org}/members/user_eh3`, { method: 'DELETE' })).status, 200);
  const om = atWorkos('user_eh3', org)[0]!.id;
  // only MOGA: the organization's own owner is refused
  assert.equal((await own(`/v1/admin/orgs/${org}/ending`, { body: { membership: om, act: 'retry' } })).status, 403);
  assert.deepEqual(
    (await moga(`/v1/admin/orgs/${org}/ending`)).body.held.map((h: { membership: string; refused: boolean }) => [h.membership, h.refused]),
    [[om, true]],
  );
  // retried while WorkOS still refuses: said so, and still held
  let r = await moga(`/v1/admin/orgs/${org}/ending`, { membership: om, act: 'retry' });
  assert.deepEqual([r.status, r.body.result, r.body.user, r.body.tries], [200, 'refused', 'user_eh3', 2]);
  assert.equal((await moga(`/v1/admin/orgs/${org}/ending`, { membership: 'om_nope', act: 'retry' })).body.result, 'not_held');
  assert.equal((await moga(`/v1/admin/orgs/${org}/ending`, { membership: om, act: 'drop' })).status, 400);
  // cleared: no longer tried, and still out, past any number of later removals
  r = await moga(`/v1/admin/orgs/${org}/ending`, { membership: om, act: 'clear' });
  assert.deepEqual([r.status, r.body.result, r.body.held], [200, 'cleared', []]);
  assert.deepEqual((await held(org)).length, 0);
  for (let i = 0; i < 201; i++) {
    await orgAsk(env, org, { op: 'member', user: `user_ex${i}`, role: 'member', membership: `om_ex${i}`, add: true });
    await orgAsk(env, org, { op: 'member', user: `user_ex${i}`, role: null, ended: [`om_ex${i}`] });
    await orgAsk(env, org, { op: 'ending', done: [`om_ex${i}`] });
  }
  assert.equal((await they('/v1/me/orgs')).body.orgs.length, 0, 'their read of WorkOS keeps them out');
  assert.equal(await onRoster(org, 'user_eh3'), false);
  // audited, with who did it
  const trail = await moga(`/v1/admin/audit?target=${org}`);
  assert.deepEqual(
    trail.body.audit
      ?.filter((e: { action: string }) => e.action === 'org_ending')
      .map((e: { detail: { act: string; result: string } }) => [e.detail.act, e.detail.result]) ?? trail.body,
    [
      ['clear', 'cleared'],
      ['retry', 'refused'],
    ],
  );
  // an admin's invitation still takes it back: WorkOS has it, so they rejoin with it
  const back = await own(`/v1/orgs/${org}/invitations`, { body: { email: 'user_eh3@example.com' } });
  assert.deepEqual([back.status, back.body.rejoined], [200, 'user_eh3']);
  assert.equal(await onRoster(org, 'user_eh3'), true);
});

test('MOGA retrying a membership once WorkOS ends it: ended, and the person can be invited as anyone', async (t) => {
  const { own, org } = await team('user_eo4', 'user_eh4');
  t.after(() => fake.refuse(null));
  refuseDeletes(403);
  assert.equal((await own(`/v1/orgs/${org}/members/user_eh4`, { method: 'DELETE' })).status, 200);
  const om = atWorkos('user_eh4', org)[0]!.id;
  fake.refuse(null);
  const r = await moga(`/v1/admin/orgs/${org}/ending`, { membership: om, act: 'retry' });
  assert.deepEqual([r.status, r.body.result, r.body.held], [200, 'ended', []]);
  assert.equal(atWorkos('user_eh4', org).length, 0);
  const inv = await own(`/v1/orgs/${org}/invitations`, { body: { email: 'user_eh4@example.com' } });
  assert.equal(inv.status, 201);
  assert.equal(inv.body.rejoined, undefined);
});

test('the space: a cleared membership stays removed past every trim, and settling it lets its person join again', () => {
  const s = new SpaceCore(memorySql());
  s.answer({ op: 'org', set: { name: 'Org', owner: 'user_a', seats: 3, quota: null, plan: 'team', created: '', state: 'active', sub: null } });
  s.answer({ op: 'member', user: 'user_a', role: 'owner', membership: 'om_a', add: true });
  s.answer({ op: 'member', user: 'user_b', role: 'member', membership: 'om_b', add: true });
  s.answer({ op: 'member', user: 'user_b', role: null, ended: ['om_b'] });
  assert.equal(s.answer({ op: 'ending', clear: 'om_nope' }).cleared, null);
  const c = s.answer({ op: 'ending', clear: 'om_b' });
  assert.equal(c.cleared?.user, 'user_b');
  assert.deepEqual([c.held, c.kept, c.ending], [[], [{ membership: 'om_b', user: 'user_b' }], []]);
  for (let i = 0; i < 250; i++) {
    s.answer({ op: 'member', user: `user_x${i}`, role: 'member', membership: `om_x${i}`, add: true });
    s.answer({ op: 'member', user: `user_x${i}`, role: null, ended: [`om_x${i}`] });
    s.answer({ op: 'ending', done: [`om_x${i}`] });
  }
  s.answer({ op: 'member', user: 'user_b', role: 'member', membership: 'om_b', join: true });
  assert.equal(s.answer({ op: 'member', user: 'user_b' }).ok, false, 'a read of WorkOS never brings it back');
  assert.deepEqual(s.answer({ op: 'ending', settle: ['om_b'] }).kept, []);
  s.answer({ op: 'member', user: 'user_b', role: 'member', membership: 'om_b', join: true });
  assert.equal(s.answer({ op: 'member', user: 'user_b' }).ok, true, 'invited again, they rejoin with it');
});
