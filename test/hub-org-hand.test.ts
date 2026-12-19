// #2052. An owner handing an organization on while an admin removes or lowers the person it goes to: whichever reaches
// the organization's space first wins, and the organization never ends with no owner. The space's asks are sent in the
// racy order directly (SpaceCore), and through the Hub with the hand-on let in just before or after the admin's ask
// reaches the space. WorkOS is a stand-in (workos-fake.ts).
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
async function person(id: string) {
  await seedPerson(env, id, id, `${id}@example.com`);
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
const cached = async (user: string) => (await orgAsk(env, user, { op: 'orgs' })).orgs ?? {};
const roles = async (org: string) => ((await orgAsk(env, org, { op: 'org' })).members ?? []).map((m) => [m.user, m.role]);

/** An organization of `owner` with `admin` and `heir` on it, each read in from WorkOS, admin made one. */
async function team(owner: string, admin: string, heir: string) {
  const own = await person(owner);
  const org = (await own('/v1/orgs', { body: { name: 'Team' } })).body.id as string;
  await fetch(`${url}/v1/admin/plans/${org}`, { method: 'PUT', headers: { authorization: 'Bearer secret' }, body: JSON.stringify({ plan: 'team', seats: 5 }) });
  fake.join(admin, org);
  fake.join(heir, org);
  const adm = await person(admin);
  await adm('/v1/me/orgs');
  await (
    await person(heir)
  )('/v1/me/orgs');
  assert.equal((await own(`/v1/orgs/${org}/members/${admin}`, { method: 'PUT', body: { role: 'admin' } })).status, 200);
  return { own, adm, org };
}

/** Runs `step` once, when the organization's space gets the first ask `pick` chooses: before it answers, or after. */
function race(org: string, pick: (a: any) => boolean, step: () => Promise<unknown>, when: 'before' | 'after' = 'before') {
  const real = env.SPACES!;
  env.SPACES = {
    idFromName: (n) => real.idFromName(n),
    get: (id) => ({
      fetch: async (req) => {
        const stub = real.get(id);
        if (req.headers.get('x-space') !== org || !pick(await req.clone().json())) return stub.fetch(req);
        env.SPACES = real;
        if (when === 'before') await step();
        const r = await stub.fetch(req);
        if (when === 'after') await step();
        return r;
      },
    }),
  };
}

test("the space: a removal or a role change that comes after a hand-on leaves the new owner's row as it is", () => {
  const s = new SpaceCore(memorySql());
  s.answer({ op: 'org', set: { name: 'Org', owner: 'user_a', seats: 3, quota: null, plan: 'team', created: '', state: 'active', sub: null } });
  s.answer({ op: 'member', user: 'user_a', role: 'owner', membership: 'om_a', add: true });
  s.answer({ op: 'member', user: 'user_b', role: 'member', membership: 'om_b', add: true });
  assert.equal(s.answer({ op: 'hand', from: 'user_a', to: 'user_b' }).ok, true);
  // asked for by an admin who read the roster before the hand-on
  const lowered = s.answer({ op: 'member', user: 'user_b', role: 'member' });
  assert.deepEqual([lowered.ok, lowered.owner], [false, true]);
  const removed = s.answer({ op: 'member', user: 'user_b', role: null, ended: ['om_b'] });
  assert.deepEqual([removed.ok, removed.owner], [false, true]);
  assert.deepEqual(
    s.answer({ op: 'org' }).members!.map((m) => [m.user, m.role, m.membership]),
    [
      ['user_a', 'admin', 'om_a'],
      ['user_b', 'owner', 'om_b'],
    ],
  );
  // nor does a read of WorkOS find the owner's membership ended
  s.answer({ op: 'member', user: 'user_b', role: 'member', membership: 'om_b', join: true });
  assert.equal(s.answer({ op: 'member', user: 'user_b' }).ok, true);
  // the former owner, now an admin, is removed as anyone else; deleting the organization takes its owner's row too
  assert.equal(s.answer({ op: 'member', user: 'user_a', role: null }).ok, true);
  assert.equal(s.answer({ op: 'member', user: 'user_b', role: null, deleting: true }).ok, true);
  assert.deepEqual(s.answer({ op: 'org' }).members, []);
});

test('the space: a hand-on that comes after the removal of the person it goes to is refused', () => {
  const s = new SpaceCore(memorySql());
  s.answer({ op: 'org', set: { name: 'Org', owner: 'user_a', seats: 3, quota: null, plan: 'team', created: '', state: 'active', sub: null } });
  s.answer({ op: 'member', user: 'user_a', role: 'owner', membership: 'om_a', add: true });
  s.answer({ op: 'member', user: 'user_b', role: 'member', membership: 'om_b', add: true });
  assert.equal(s.answer({ op: 'member', user: 'user_b', role: null, ended: ['om_b'] }).ok, true);
  assert.equal(s.answer({ op: 'hand', from: 'user_a', to: 'user_b' }).ok, false);
  assert.equal(s.answer({ op: 'org' }).org!.owner, 'user_a');
});

test('an admin removing the person the owner hands the organization to meanwhile: the new owner stays, at WorkOS too', async () => {
  const { own, adm, org } = await team('user_o1', 'user_a1', 'user_h1');
  const held = () => fake.memberships.filter((m) => m.user_id === 'user_h1' && m.organization_id === org).length;
  // the admin read the roster (user_h1 a member); the owner's hand-on reaches the space before the removal does
  race(
    org,
    (a) => a.op === 'member' && a.user === 'user_h1' && a.role === null,
    async () => assert.equal((await own(`/v1/orgs/${org}/members/user_h1`, { method: 'PUT', body: { role: 'owner' } })).status, 200),
  );
  const r = await adm(`/v1/orgs/${org}/members/user_h1`, { method: 'DELETE' });
  assert.equal(r.status, 409);
  assert.equal((await orgAsk(env, org, { op: 'org' })).org!.owner, 'user_h1');
  assert.deepEqual(await roles(org), [
    ['user_o1', 'admin'],
    ['user_a1', 'admin'],
    ['user_h1', 'owner'],
  ]);
  assert.equal(held(), 1, 'their WorkOS membership is not ended');
  assert.equal((await cached('user_h1'))[org], 'owner');
});

test('an owner handing the organization to someone an admin has just removed: the hand-on is refused', async () => {
  const { adm, org } = await team('user_o2', 'user_a2', 'user_h2');
  let handed: boolean | undefined;
  // the removal reaches the space first; the hand-on, asked for by an owner who read the roster before it, comes
  // before the removal's WorkOS memberships are ended
  race(
    org,
    (a) => a.op === 'member' && a.user === 'user_h2' && a.role === null,
    async () => (handed = (await orgAsk(env, org, { op: 'hand', from: 'user_o2', to: 'user_h2' })).ok),
    'after',
  );
  assert.equal((await adm(`/v1/orgs/${org}/members/user_h2`, { method: 'DELETE' })).status, 200);
  assert.equal(handed, false);
  assert.equal((await orgAsk(env, org, { op: 'org' })).org!.owner, 'user_o2');
  assert.deepEqual(await roles(org), [
    ['user_o2', 'owner'],
    ['user_a2', 'admin'],
  ]);
  assert.equal((await cached('user_o2'))[org], 'owner');
  assert.equal((await cached('user_h2'))[org], undefined);
});

test('an admin lowering the person the owner hands the organization to meanwhile: they stay its owner', async () => {
  const { own, adm, org } = await team('user_o3', 'user_a3', 'user_h3');
  race(
    org,
    (a) => a.op === 'member' && a.user === 'user_h3' && a.role === 'member' && !a.join,
    async () => assert.equal((await own(`/v1/orgs/${org}/members/user_h3`, { method: 'PUT', body: { role: 'owner' } })).status, 200),
  );
  const r = await adm(`/v1/orgs/${org}/members/user_h3`, { method: 'PUT', body: { role: 'member' } });
  assert.equal(r.status, 409);
  assert.deepEqual(await roles(org), [
    ['user_o3', 'admin'],
    ['user_a3', 'admin'],
    ['user_h3', 'owner'],
  ]);
  assert.equal((await cached('user_h3'))[org], 'owner', 'their own record is not lowered');
});

const ending = async (org: string) => (await orgAsk(env, org, { op: 'ending' })).ending ?? [];

test('WorkOS failing once the space has removed someone: the removal stands, they stay out, and the next removal ends them at WorkOS', async (t) => {
  const { own, adm, org } = await team('user_o4', 'user_a4', 'user_h4');
  const held = () => fake.memberships.filter((m) => m.user_id === 'user_h4' && m.organization_id === org);
  t.after(() => fake.down(0));
  race(
    org,
    (a) => a.op === 'member' && a.user === 'user_h4' && a.role === null,
    async () => fake.down(503),
    'after',
  );
  // the space has decided: the person is removed, whatever WorkOS answers after
  const r = await adm(`/v1/orgs/${org}/members/user_h4`, { method: 'DELETE' });
  // WorkOS is down, so the organization's invitations cannot be read for its view: the answer names who went
  assert.deepEqual([r.status, r.body], [200, { id: org, removed: 'user_h4' }]);
  fake.down(0);
  assert.equal(held().length, 1, 'left at WorkOS');
  assert.deepEqual(await ending(org), [held()[0]!.id], 'the space still means to end it');
  assert.equal((await cached('user_h4'))[org], undefined);
  // a removal asked for again finds nobody to remove
  assert.equal((await adm(`/v1/orgs/${org}/members/user_h4`, { method: 'DELETE' })).status, 404);
  // the organization's next removal ends the membership left at WorkOS
  assert.equal((await own(`/v1/orgs/${org}/members/user_a4`, { method: 'DELETE' })).status, 200);
  assert.equal(held().length, 0, 'ended at WorkOS');
  assert.deepEqual(await ending(org), []);
  assert.deepEqual(await roles(org), [['user_o4', 'owner']]);
});

test('a membership WorkOS failed to end stays out however many removals come after, until a later try ends it', async (t) => {
  const { adm, org } = await team('user_o5', 'user_a5', 'user_h5');
  const held = () => fake.memberships.filter((m) => m.user_id === 'user_h5' && m.organization_id === org);
  const deletes = (method: string, path: string) => (method === 'DELETE' && path.startsWith('/user_management/organization_memberships/') ? 503 : undefined);
  fake.refuse(deletes);
  t.after(() => fake.refuse(null));
  assert.equal((await adm(`/v1/orgs/${org}/members/user_h5`, { method: 'DELETE' })).status, 200);
  const om = held()[0]!.id;
  assert.deepEqual(await ending(org), [om]);
  // more removals than the roster's memory of removed memberships keeps
  for (let i = 0; i < 201; i++) {
    await orgAsk(env, org, { op: 'member', user: `user_x${i}`, role: 'member', membership: `om_x${i}`, add: true });
    assert.equal((await orgAsk(env, org, { op: 'member', user: `user_x${i}`, role: null })).ok, true);
  }
  // their own read of WorkOS, which still lists the membership (and still fails to end it), keeps them out
  const h5 = await person('user_h5');
  assert.equal((await h5('/v1/me/orgs')).body.orgs.length, 0);
  assert.equal((await orgAsk(env, org, { op: 'member', user: 'user_h5' })).ok, false, 'not on the roster');
  assert.deepEqual(await ending(org), [om]);
  assert.equal(held().length, 1);
  // WorkOS ends memberships again: their next read finds it, ends it, and the space lets go of it
  fake.refuse(null);
  assert.equal((await h5('/v1/me/orgs')).body.orgs.length, 0);
  assert.equal(held().length, 0, 'ended at WorkOS');
  assert.deepEqual(await ending(org), []);
  assert.equal((await orgAsk(env, org, { op: 'member', user: 'user_h5' })).ok, false);
});

test('the space: a trim of the removed memberships keeps one WorkOS has not ended yet, and a read of WorkOS never brings it back', () => {
  const s = new SpaceCore(memorySql());
  s.answer({ op: 'org', set: { name: 'Org', owner: 'user_a', seats: 3, quota: null, plan: 'team', created: '', state: 'active', sub: null } });
  s.answer({ op: 'member', user: 'user_a', role: 'owner', membership: 'om_a', add: true });
  s.answer({ op: 'member', user: 'user_b', role: 'member', membership: 'om_b', add: true });
  assert.equal(s.answer({ op: 'member', user: 'user_b', role: null, ended: ['om_b', 'om_b2'] }).ok, true);
  assert.deepEqual(s.answer({ op: 'ending' }).ending, ['om_b', 'om_b2']);
  for (let i = 0; i < 250; i++) {
    s.answer({ op: 'member', user: `user_x${i}`, role: 'member', membership: `om_x${i}`, add: true });
    s.answer({ op: 'member', user: `user_x${i}`, role: null, ended: [`om_x${i}`] });
    s.answer({ op: 'ending', done: [`om_x${i}`] });
  }
  // the first of the removed, long past the last 200, is still remembered while WorkOS has it
  const back = s.answer({ op: 'member', user: 'user_b', role: 'member', membership: 'om_b', join: true });
  assert.equal(s.answer({ op: 'member', user: 'user_b' }).ok, false);
  assert.deepEqual(back.ending, ['om_b', 'om_b2'], 'the read is told what is left to end');
  // ended at WorkOS (or found gone): no longer pending
  assert.deepEqual(s.answer({ op: 'ending', done: ['om_b'] }).ending, ['om_b2']);
  // a membership other than the ended ones (invited again) joins as any other
  s.answer({ op: 'member', user: 'user_b', role: 'member', membership: 'om_b3', join: true });
  assert.equal(s.answer({ op: 'member', user: 'user_b' }).ok, true);
});

/** WorkOS answers every delete of a membership with `status` (0: ends them again), counting the tries. */
function refuseDeletes(status: number) {
  const tries: string[] = [];
  fake.refuse((method, path) => {
    if (method !== 'DELETE' || !path.startsWith('/user_management/organization_memberships/')) return;
    tries.push(path.slice(path.lastIndexOf('/') + 1));
    return status || undefined;
  });
  return tries;
}

test('inviting someone again whose removal WorkOS has not ended yet: ended first, else refused until it can be', async (t) => {
  const { adm, org } = await team('user_o6', 'user_a6', 'user_h6');
  const atWorkos = () => fake.memberships.filter((m) => m.user_id === 'user_h6' && m.organization_id === org);
  const invited = () => fake.invitations.filter((i) => i.organization_id === org && i.email === 'user_h6@example.com');
  t.after(() => fake.refuse(null));
  refuseDeletes(503);
  assert.equal((await adm(`/v1/orgs/${org}/members/user_h6`, { method: 'DELETE' })).status, 200);
  const om = atWorkos()[0]!.id;
  assert.deepEqual(await ending(org), [om]);
  // WorkOS still cannot end it: an invitation now would let them back with the old membership, which the space then
  // ends at their next read, so it is refused, and may be asked for again
  const r = await adm(`/v1/orgs/${org}/invitations`, { body: { email: 'user_h6@example.com' } });
  assert.equal(r.status, 503);
  assert.match(r.body.error, /try again/);
  assert.equal(invited().length, 0, 'nobody invited');
  // someone else is invited all the same
  assert.equal((await adm(`/v1/orgs/${org}/invitations`, { body: { email: 'someone@example.com' } })).status, 201);
  // WorkOS ends memberships again: the invitation ends the old one first, then invites
  fake.refuse(null);
  assert.equal((await adm(`/v1/orgs/${org}/invitations`, { body: { email: 'user_h6@example.com' } })).status, 201);
  assert.equal(atWorkos().length, 0, 'the old membership ended at WorkOS');
  assert.deepEqual(await ending(org), []);
  assert.equal(invited().length, 1);
  // accepted, the new membership joins as a member and stays
  fake.join('user_h6', org);
  const h6 = await person('user_h6');
  assert.deepEqual(
    (await h6('/v1/me/orgs')).body.orgs.map((o: { id: string; role: string }) => [o.id, o.role]),
    [[org, 'member']],
  );
  assert.equal((await h6('/v1/me/orgs')).body.orgs.length, 1, 'a later read keeps them');
});

test('a delete WorkOS refuses for good (a 4xx) is not tried again on each removal, and still keeps its person out', async (t) => {
  const { own, adm, org } = await team('user_o7', 'user_a7', 'user_h7');
  t.after(() => fake.refuse(null));
  const tries = refuseDeletes(403);
  assert.equal((await adm(`/v1/orgs/${org}/members/user_h7`, { method: 'DELETE' })).status, 200);
  const om = fake.memberships.find((m) => m.user_id === 'user_h7' && m.organization_id === org)!.id;
  assert.deepEqual(tries, [om]);
  const kept = (await orgAsk(env, org, { op: 'ending' })).held ?? [];
  assert.deepEqual(
    kept.map((h) => [h.membership, h.user, h.tries, h.refused]),
    [[om, 'user_h7', 1, true]],
  );
  assert.match(kept[0]!.error ?? '', /403|unavailable/);
  assert.deepEqual(await ending(org), [], 'nothing left to try again');
  // the next removal ends only its own membership, and their read of WorkOS neither tries it again nor lets them in
  tries.length = 0;
  fake.join('user_b7', org);
  await (
    await person('user_b7')
  )('/v1/me/orgs');
  assert.equal((await own(`/v1/orgs/${org}/members/user_b7`, { method: 'DELETE' })).status, 200);
  assert.equal(tries.length, 1);
  assert.notEqual(tries[0], om);
  assert.equal((await (await person('user_h7'))('/v1/me/orgs')).body.orgs.length, 0);
  assert.equal(tries.length, 1, 'not tried again');
  assert.equal((await orgAsk(env, org, { op: 'member', user: 'user_h7' })).ok, false);
  // inviting them again is refused while WorkOS has it: that is no outage to wait out
  const r = await adm(`/v1/orgs/${org}/invitations`, { body: { email: 'user_h7@example.com' } });
  assert.equal(r.status, 409);
  // once WorkOS lets it go (ended outside the Hub: a 404), inviting them tries it once more, and it is done
  fake.refuse(null);
  fake.drop('user_h7', org);
  assert.equal((await adm(`/v1/orgs/${org}/invitations`, { body: { email: 'user_h7@example.com' } })).status, 201);
  assert.deepEqual(
    ((await orgAsk(env, org, { op: 'ending' })).held ?? []).map((h) => h.user),
    ['user_b7'],
    'theirs is done; the other refused one stays',
  );
});

test('the space: a delete WorkOS refused for good stays, blocking its membership, but is no longer offered to try', () => {
  const s = new SpaceCore(memorySql());
  s.answer({ op: 'org', set: { name: 'Org', owner: 'user_a', seats: 3, quota: null, plan: 'team', created: '', state: 'active', sub: null } });
  s.answer({ op: 'member', user: 'user_a', role: 'owner', membership: 'om_a', add: true });
  s.answer({ op: 'member', user: 'user_b', role: 'member', membership: 'om_b', add: true });
  s.answer({ op: 'member', user: 'user_c', role: 'member', membership: 'om_c', add: true });
  s.answer({ op: 'member', user: 'user_b', role: null, ended: ['om_b'] });
  s.answer({ op: 'member', user: 'user_c', role: null, ended: ['om_c'] });
  const r = s.answer({
    op: 'ending',
    failed: [
      { membership: 'om_b', error: 'WorkOS: forbidden', lasting: true },
      { membership: 'om_c', error: 'WorkOS: unavailable', lasting: false },
    ],
  });
  assert.deepEqual(r.ending, ['om_c']);
  assert.deepEqual(
    r.held?.map((h) => [h.membership, h.user, h.tries, h.error, h.refused]),
    [
      ['om_b', 'user_b', 1, 'WorkOS: forbidden', true],
      ['om_c', 'user_c', 1, 'WorkOS: unavailable', false],
    ],
  );
  s.answer({ op: 'ending', failed: [{ membership: 'om_c', error: 'WorkOS: unavailable', lasting: false }] });
  assert.equal(s.answer({ op: 'ending' }).held?.find((h) => h.membership === 'om_c')?.tries, 2);
  // a read of WorkOS that lists the refused one is refused all the same, and offered nothing to end
  const back = s.answer({ op: 'member', user: 'user_b', role: 'member', membership: 'om_b', join: true });
  assert.equal(s.answer({ op: 'member', user: 'user_b' }).ok, false);
  assert.deepEqual(back.ending, ['om_c']);
});
