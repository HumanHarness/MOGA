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
  const r = await fetch(`${url}${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: 'Bearer secret' }, body: body ? JSON.stringify(body) : undefined });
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
