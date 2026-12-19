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

test('WorkOS failing once the space has removed someone: they stay removed, and no read of WorkOS brings them back', async (t) => {
  const { adm, org } = await team('user_o4', 'user_a4', 'user_h4');
  t.after(() => fake.down(0));
  race(
    org,
    (a) => a.op === 'member' && a.user === 'user_h4' && a.role === null,
    async () => fake.down(503),
    'after',
  );
  assert.equal((await adm(`/v1/orgs/${org}/members/user_h4`, { method: 'DELETE' })).status, 500);
  fake.down(0);
  assert.equal(fake.memberships.filter((m) => m.user_id === 'user_h4' && m.organization_id === org).length, 1, 'left at WorkOS');
  assert.equal((await cached('user_h4'))[org], undefined);
  assert.equal((await (await person('user_h4'))('/v1/me/orgs')).body.orgs.length, 0, 'a read of WorkOS keeps them out');
  assert.deepEqual(await roles(org), [
    ['user_o4', 'owner'],
    ['user_a4', 'admin'],
  ]);
});
