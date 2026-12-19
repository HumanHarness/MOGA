// #2052. An organization's people as WorkOS pages them, and the Hub's record of them while they change: lists whole
// across pages, a page read while people come and go, a read overtaken by a newer one, a role lowered while WorkOS is
// down, and a seeded run of revocations, invitations, downgrades, outages and cache expiry checked after every step.
// WorkOS is a stand-in (workos-fake.ts) that pages as WorkOS does; the Hub, its spaces and rooms are the real code in
// this process. Replay a run with ORG_SEED=7, stress with ORG_SEEDS=40 ORG_STEPS=60.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, memorySql, r2, serve } from '../hub/local.ts';
import { orgAsk, session, SpaceCore } from '../hub/space.ts';
import { seedPerson } from '../hub/people.ts';
import { refreshOrgs, remainsMember } from '../hub/workos.ts';
import { RoomAccess, type Attachment, type Socket } from '../hub/room-access.ts';
import type { Role } from '../hub/base.ts';
import { fakeWorkos } from './workos-fake.ts';
import { rng } from './live-room.ts';

const fake = await fakeWorkos();
after(() => fake.close());
const env: Env = {
  DB: d1(),
  BLOBS: r2(),
  HUB_ADMIN_TOKEN: 'secret',
  HUB_ADMIN_ORG: fake.org(),
  WORKOS_API_KEY: 'sk_test',
  WORKOS_API: fake.url,
};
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
const moga = (path: string, body: unknown) =>
  fetch(`${url}${path}`, {
    method: 'PUT',
    headers: { authorization: 'Bearer secret' },
    body: JSON.stringify(body),
  }).then(async (r) => (await r.json()) as any);

/** Organizations the Hub knows (a profile in their space, their founder its owner), each one WorkOS has too. */
async function orgsOf(count: number, founder = 'user_founder') {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const id = fake.org();
    await orgAsk(env, id, {
      op: 'org',
      set: {
        name: `Org ${i}`,
        owner: founder,
        seats: 500,
        quota: null,
        plan: 'team',
        created: new Date().toISOString(),
        state: 'active',
        sub: null,
      },
    });
    await orgAsk(env, id, { op: 'member', user: founder, role: 'owner', add: true });
    out.push(id);
  }
  return out;
}
const cached = async (user: string) => (await orgAsk(env, user, { op: 'orgs' })).orgs ?? {};
const roster = async (org: string) => ((await orgAsk(env, org, { op: 'org' })).members ?? []).map((m) => m.user);

test('lists stay whole on every page: none, one page, and past the first hundred, with staff on the last', async () => {
  const none = await person('user_none');
  assert.deepEqual((await none('/v1/me/orgs')).body.orgs, [], 'an empty page');

  const few = await person('user_few');
  const three = await orgsOf(3);
  for (const o of three) fake.join('user_few', o);
  assert.equal((await few('/v1/me/orgs')).body.orgs.length, 3, 'one page');

  // joined MOGA's own organization first, so WorkOS (newest first) gives it on the last page
  fake.join('user_many', env.HUB_ADMIN_ORG!, 'org-moga-admin');
  const many = await orgsOf(230);
  for (const o of many) fake.join('user_many', o);
  const reads = fake.calls.length;
  assert.equal(Object.keys(await refreshOrgs(env, 'user_many')).length, 230, 'all three pages');
  assert.deepEqual(
    fake.calls.slice(reads).map((c) => c.page),
    [0, 1, 2],
  );
  assert.equal((await orgAsk(env, 'user_many', { op: 'orgs' })).staff, true, 'the staff role on the last page counts');
  assert.equal(await remainsMember(env, many[0]!, 'user_many'), true, 'the oldest, on the last page, is not locked out');
  assert.ok((await roster(many[0]!)).includes('user_many'));
});

test("an organization's invitations past the first hundred: seats, the same address twice, taking one back, deleting", async () => {
  const ana = await person('user_ana');
  const org = (await ana('/v1/orgs', { body: { name: 'Big' } })).body.id as string;
  await moga(`/v1/admin/plans/${org}`, { plan: 'team', seats: 152 });
  const sent = Array.from({ length: 150 }, (_, i) => fake.invite(`p${i}@example.com`, org));
  const admin = await ana(`/v1/orgs/${org}`);
  assert.equal(admin.body.invitations.length, 150, 'an admin sees every invitation');
  assert.equal(admin.body.taken, 151);
  assert.equal(
    (
      await ana(`/v1/orgs/${org}/invitations`, {
        body: { email: 'p0@example.com' },
      })
    ).status,
    409,
    'the oldest is on page two',
  );
  assert.equal(
    (
      await ana(`/v1/orgs/${org}/invitations`, {
        body: { email: 'new@example.com' },
      })
    ).status,
    201,
  );
  const full = await ana(`/v1/orgs/${org}/invitations`, {
    body: { email: 'more@example.com' },
  });
  assert.equal(full.status, 409, 'every seat counted, however many pages');
  assert.equal(
    (
      await ana(`/v1/orgs/${org}/invitations/${sent[0]!.id}`, {
        method: 'DELETE',
      })
    ).status,
    200,
  );

  // a member sees the same people and invitations as the admin
  fake.invitations.find((i) => i.email === 'new@example.com')!.state = 'accepted';
  fake.join('user_newbie', org);
  const newbie = await person('user_newbie');
  await newbie('/v1/me/orgs');
  const seen = (await newbie(`/v1/orgs/${org}`)).body;
  const owner = (await ana(`/v1/orgs/${org}`)).body;
  assert.deepEqual([seen.members, seen.invitations, seen.taken], [owner.members, owner.invitations, owner.taken]);
  assert.equal(seen.invitations.length, 149);

  assert.deepEqual((await ana(`/v1/orgs/${org}`, { method: 'DELETE' })).body, {
    id: org,
    deleted: true,
  });
  assert.equal(fake.invitations.filter((i) => i.organization_id === org && i.state === 'pending').length, 0, 'every page taken back');
});

test('people coming and going while the pages are read: the next read has them all', async () => {
  const user = 'user_moving';
  const list = await orgsOf(150);
  for (const o of list) fake.join(user, o);
  const gone = list[0]!; // the oldest: page two, read after the change
  const late = (await orgsOf(1))[0]!; // joins on page one, already read
  fake.hold(async (call, phase) => {
    if (call.kind === 'memberships' && call.path.endsWith(user) && call.page === 0 && phase === 'send') {
      fake.drop(user, gone);
      fake.join(user, late);
    }
  });
  const first = await refreshOrgs(env, user);
  fake.hold(() => undefined);
  assert.equal(first[gone], undefined, 'gone before its page was read');
  assert.equal(first[late], undefined, 'came after its page was read');
  // WorkOS's events for both read again
  const second = await refreshOrgs(env, user);
  assert.deepEqual([second[gone], second[late], Object.keys(second).length], [undefined, 'member', 150]);
});

test('a read overtaken by a newer one does not bring back a membership WorkOS ended', async () => {
  const user = 'user_overtaken';
  const [org] = await orgsOf(1);
  fake.join(user, org!);
  await refreshOrgs(env, user);
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  let first = true;
  fake.hold(async (call, phase) => {
    if (call.kind === 'memberships' && call.path.endsWith(user) && phase === 'send' && first) {
      first = false;
      await held;
    }
  });
  // a sign-in's read, under way with the membership in its page
  const slow = refreshOrgs(env, user);
  await new Promise((r) => setTimeout(r, 20));
  // the dashboard ends it, and its event's read comes back first
  fake.drop(user, org!);
  assert.equal((await refreshOrgs(env, user))[org!], undefined);
  release();
  await slow;
  fake.hold(() => undefined);
  assert.equal((await cached(user))[org!], undefined, 'the older read is not kept over the newer');
  assert.equal(await remainsMember(env, org!, user), false);
});

test('a lowered role holds while WorkOS is down: the former admin no longer acts as one', async (t) => {
  const own = await person('user_own');
  const org = (await own('/v1/orgs', { body: { name: 'Roles' } })).body.id as string;
  await moga(`/v1/admin/plans/${org}`, { plan: 'team', seats: 5 });
  fake.join('user_adm', org);
  fake.join('user_third', org);
  const adm = await person('user_adm');
  const third = await person('user_third');
  await adm('/v1/me/orgs');
  await third('/v1/me/orgs');
  assert.equal(
    (
      await own(`/v1/orgs/${org}/members/user_adm`, {
        method: 'PUT',
        body: { role: 'admin' },
      })
    ).status,
    200,
  );
  assert.equal((await cached('user_adm'))[org], 'admin');
  fake.down(503);
  t.after(() => fake.down(0));
  // the answer needs WorkOS (its invitations); the role is lowered all the same
  await own(`/v1/orgs/${org}/members/user_adm`, {
    method: 'PUT',
    body: { role: 'member' },
  });
  assert.equal((await cached('user_adm'))[org], 'member', "the person's own record lowered at once, not on WorkOS's next read");
  assert.equal(
    (
      await adm(`/v1/orgs/${org}/members/user_third`, {
        method: 'PUT',
        body: { role: 'admin' },
      })
    ).status,
    403,
  );
  fake.down(0);
  assert.equal((await own(`/v1/orgs/${org}`)).body.members.find((m: any) => m.id === 'user_third').role, 'member');
});

test('a member removed while a read of theirs is under way is not put back on the roster', async () => {
  const own = await person('user_lead');
  const org = (await own('/v1/orgs', { body: { name: 'Roster' } })).body.id as string;
  await moga(`/v1/admin/plans/${org}`, { plan: 'team', seats: 5 });
  fake.join('user_leaving', org);
  const leaving = await person('user_leaving');
  await leaving('/v1/me/orgs');
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  let first = true;
  fake.hold(async (call, phase) => {
    if (call.kind === 'memberships' && call.path.endsWith('user_leaving') && phase === 'send' && first) {
      first = false;
      await held;
    }
  });
  const reading = refreshOrgs(env, 'user_leaving');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await own(`/v1/orgs/${org}/members/user_leaving`, { method: 'DELETE' })).status, 200);
  release();
  await reading;
  fake.hold(() => undefined);
  assert.ok(!(await roster(org)).includes('user_leaving'), 'not on the roster again');
  assert.equal((await own(`/v1/orgs/${org}`)).body.taken, 1);
  assert.equal(await remainsMember(env, org, 'user_leaving'), false);
});

test('removed by the Hub after WorkOS ended and an invitation renewed the membership: it stays removed', async () => {
  const own = await person('user_host');
  const org = (await own('/v1/orgs', { body: { name: 'Renewed' } })).body.id as string;
  await moga(`/v1/admin/plans/${org}`, { plan: 'team', seats: 5 });
  fake.join('user_back', org);
  const back = await person('user_back');
  await back('/v1/me/orgs');
  // ended at WorkOS's dashboard (the roster keeps its old membership), then invited again: a new membership
  fake.drop('user_back', org);
  await refreshOrgs(env, 'user_back');
  fake.join('user_back', org);
  assert.equal((await back('/v1/me/orgs')).body.orgs.length, 1);
  assert.equal((await own(`/v1/orgs/${org}/members/user_back`, { method: 'DELETE' })).status, 200);
  assert.equal(fake.memberships.filter((m) => m.user_id === 'user_back').length, 0, "WorkOS's current membership ended too");
  assert.deepEqual((await back('/v1/me/orgs')).body.orgs, [], 'not back on their next read');
  assert.ok(!(await roster(org)).includes('user_back'));
});

test('WorkOS down part way through the pages: nothing half read is kept, a room asks again, and it lets them in once up', async (t) => {
  const user = 'user_outage';
  const list = await orgsOf(150);
  for (const o of list) fake.join(user, o);
  assert.equal(Object.keys(await refreshOrgs(env, user)).length, 150);
  // the record has expired; WorkOS has just ended one of them, and fails on the second page
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 11 * 60_000 });
  fake.drop(user, list[149]!);
  fake.hold((call) => (call.kind === 'memberships' && call.path.endsWith(user) && call.page === 1 ? 503 : undefined));
  t.after(() => fake.hold(() => undefined));
  await assert.rejects(refreshOrgs(env, user));
  assert.equal(Object.keys(await cached(user)).length, 150, 'no first page kept alone');
  await assert.rejects(remainsMember(env, list[0]!, user), 'a room withholds and asks again (retry), never says "not yours"');
  fake.hold(() => undefined);
  assert.equal(await remainsMember(env, list[0]!, user), true);
  assert.equal(await remainsMember(env, list[149]!, user), false);
});

test('a role changed after WorkOS ended the membership does not give the organization back', async () => {
  const own = await person('user_boss');
  const org = (await own('/v1/orgs', { body: { name: 'Ended' } })).body.id as string;
  await moga(`/v1/admin/plans/${org}`, { plan: 'team', seats: 5 });
  fake.join('user_ended', org);
  const ended = await person('user_ended');
  await ended('/v1/me/orgs');
  // ended in WorkOS's dashboard and its event read: the record drops it, the roster still has the row
  fake.drop('user_ended', org);
  await refreshOrgs(env, 'user_ended');
  assert.equal((await cached('user_ended'))[org], undefined);
  await own(`/v1/orgs/${org}/members/user_ended`, { method: 'PUT', body: { role: 'admin' } });
  assert.equal((await cached('user_ended'))[org], undefined, 'not put back in their record by the role change');
  assert.equal(await remainsMember(env, org, 'user_ended'), false);
});

/** Runs fn while a read of user's memberships has its first page in hand and has not yet sent it. */
async function midRead(user: string, fn: () => Promise<unknown>) {
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  let first = true;
  fake.hold(async (call, phase) => {
    if (call.kind === 'memberships' && call.path.endsWith(user) && phase === 'send' && first) {
      first = false;
      await held;
    }
  });
  const reading = refreshOrgs(env, user);
  await new Promise((r) => setTimeout(r, 20));
  await fn();
  release();
  await reading;
  fake.hold(() => undefined);
}

test('a role changed while a read that found the membership gone is under way: the read drops it', async () => {
  const own = await person('user_chief');
  const org = (await own('/v1/orgs', { body: { name: 'Racing' } })).body.id as string;
  await moga(`/v1/admin/plans/${org}`, { plan: 'team', seats: 5 });
  fake.join('user_racing', org);
  await (
    await person('user_racing')
  )('/v1/me/orgs');
  fake.drop('user_racing', org);
  // the drop's event read lists no membership; the admin promotes them before it writes
  await midRead('user_racing', () => own(`/v1/orgs/${org}/members/user_racing`, { method: 'PUT', body: { role: 'admin' } }));
  assert.equal((await cached('user_racing'))[org], undefined);
});

test('a role changed on a membership WorkOS has since renewed: the renewed one is a member', async () => {
  const own = await person('user_rehost');
  const org = (await own('/v1/orgs', { body: { name: 'Renewing' } })).body.id as string;
  await moga(`/v1/admin/plans/${org}`, { plan: 'team', seats: 5 });
  fake.join('user_renewed', org);
  await (
    await person('user_renewed')
  )('/v1/me/orgs');
  // ended and invited again at WorkOS; its event read has the new membership in hand when the admin promotes the old
  fake.drop('user_renewed', org);
  fake.join('user_renewed', org);
  await midRead('user_renewed', () => own(`/v1/orgs/${org}/members/user_renewed`, { method: 'PUT', body: { role: 'admin' } }));
  assert.equal((await own(`/v1/orgs/${org}`)).body.members.find((m: any) => m.id === 'user_renewed').role, 'member');
  assert.equal((await cached('user_renewed'))[org], 'member', 'the record agrees with the roster');
});

test('a slow read that listed the old membership does not undo a role given to the renewed one', async () => {
  const own = await person('user_keeper');
  const org = (await own('/v1/orgs', { body: { name: 'Slow' } })).body.id as string;
  await moga(`/v1/admin/plans/${org}`, { plan: 'team', seats: 5 });
  fake.join('user_slow', org);
  await (
    await person('user_slow')
  )('/v1/me/orgs');
  // a read with the old membership in hand; meanwhile it ends and is renewed, a newer read puts the new one on the
  // roster, and the admin promotes them
  await midRead('user_slow', async () => {
    fake.drop('user_slow', org);
    const renewed = fake.join('user_slow', org);
    await refreshOrgs(env, 'user_slow');
    await own(`/v1/orgs/${org}/members/user_slow`, { method: 'PUT', body: { role: 'admin' } });
    assert.equal((await orgAsk(env, org, { op: 'org' })).members!.find((m) => m.user === 'user_slow')!.membership, renewed.id);
  });
  const row = (await orgAsk(env, org, { op: 'org' })).members!.find((m) => m.user === 'user_slow')!;
  assert.deepEqual([row.role, row.membership], ['admin', fake.memberships.find((m) => m.user_id === 'user_slow')!.id], 'the newer membership stays');
  assert.equal((await cached('user_slow'))[org], 'admin');
});

test('a role change that comes after a removal does not put the person back on the roster', async () => {
  const own = await person('user_ruler');
  const org = (await own('/v1/orgs', { body: { name: 'Ghost' } })).body.id as string;
  await moga(`/v1/admin/plans/${org}`, { plan: 'team', seats: 5 });
  const m = fake.join('user_ghost', org);
  await (
    await person('user_ghost')
  )('/v1/me/orgs');
  assert.equal((await own(`/v1/orgs/${org}/members/user_ghost`, { method: 'DELETE' })).status, 200);
  // what setRole sends once it has found them on the roster, landing after the removal
  const late = await orgAsk(env, org, { op: 'member', user: 'user_ghost', role: 'admin' });
  assert.equal(late.ok, false, 'nothing changed');
  assert.ok(!(await roster(org)).includes('user_ghost'), 'no row without a membership');
  assert.equal((await own(`/v1/orgs/${org}`)).body.taken, 1, 'no seat kept');
  // invited again later: a member, not the admin the late change asked for
  assert.equal(
    fake.memberships.some((x) => x.id === m.id),
    false,
  );
  fake.join('user_ghost', org);
  await refreshOrgs(env, 'user_ghost');
  assert.equal((await cached('user_ghost'))[org], 'member');
});

test('more invitations than the Hub reads: the organization still opens, inviting says why it cannot', async () => {
  const own = await person('user_inviter');
  const org = (await own('/v1/orgs', { body: { name: 'Crowded' } })).body.id as string;
  await moga(`/v1/admin/plans/${org}`, { plan: 'team', seats: 20 });
  const first = fake.invite('first@example.com', org);
  // WorkOS keeps every invitation ever sent, taken back or accepted too
  for (let i = 0; i < 10_000; i++) fake.invite(`old${i}@example.com`, org).state = 'revoked';
  const seen = await own(`/v1/orgs/${org}`);
  assert.equal(seen.status, 200);
  assert.equal(seen.body.invitations_complete, false);
  const asked = await own(`/v1/orgs/${org}/invitations`, { body: { email: 'new@example.com' } });
  assert.equal(asked.status, 409);
  assert.match(asked.body.error, /invitations/);
  // taking one back needs no list: the oldest is past the pages read
  assert.equal((await own(`/v1/orgs/${org}/invitations/${first.id}`, { method: 'DELETE' })).status, 200);
  assert.equal(first.state, 'revoked');
  assert.equal((await own(`/v1/orgs/${org}/invitations/${first.id}`, { method: 'DELETE' })).status, 404);
  // nor is a checkout's least number of seats counted from part of them
  const pay = await own(`/v1/orgs/${org}/checkout`, { body: { seats: 1 } });
  assert.equal(pay.status, 409);
  assert.match(pay.body.error, /invitations/);
  fake.down(503);
  assert.equal((await own(`/v1/orgs/${org}/checkout`, { body: { seats: 1 } })).status, 503, 'nor from none when WorkOS is down');
  fake.down(0);
});

test('an owner handing the organization to themselves keeps it theirs; handing it on moves both records', async () => {
  const own = await person('user_selfhand');
  const org = (await own('/v1/orgs', { body: { name: 'Mine' } })).body.id as string;
  await moga(`/v1/admin/plans/${org}`, { plan: 'team', seats: 5 });
  const self = await own(`/v1/orgs/${org}/members/user_selfhand`, { method: 'PUT', body: { role: 'owner' } });
  assert.equal(self.status, 200, 'a no-op, not a refusal');
  await refreshOrgs(env, 'user_selfhand');
  const after = (await own(`/v1/orgs/${org}`)).body;
  assert.equal(after.owner, 'user_selfhand');
  assert.deepEqual(
    after.members.map((m: any) => [m.id, m.role]),
    [['user_selfhand', 'owner']],
  );
  assert.equal((await cached('user_selfhand'))[org], 'owner');
  assert.equal((await own(`/v1/orgs/${org}`, { method: 'PATCH', body: { name: 'Still mine' } })).status, 200, 'still acts as owner');

  fake.join('user_heir', org);
  const heir = await person('user_heir');
  await heir('/v1/me/orgs');
  assert.equal((await own(`/v1/orgs/${org}/members/user_heir`, { method: 'PUT', body: { role: 'owner' } })).status, 200);
  const handed = (await own(`/v1/orgs/${org}`)).body;
  assert.equal(handed.owner, 'user_heir');
  assert.deepEqual(
    handed.members.map((m: any) => [m.id, m.role]),
    [
      ['user_selfhand', 'admin'],
      ['user_heir', 'owner'],
    ],
  );
  assert.deepEqual([(await cached('user_selfhand'))[org], (await cached('user_heir'))[org]], ['admin', 'owner']);
  assert.equal((await own(`/v1/orgs/${org}/members/user_heir`, { method: 'PUT', body: { role: 'owner' } })).status, 403, 'no longer theirs to hand on');
});

test('a hand-on that fails part way leaves one owner: the roster and the profile change in one transaction', () => {
  const sql = memorySql();
  let fail = false;
  const s = new SpaceCore({
    all: (q, ...a) => {
      // the profile's new owner, written after both roster rows changed
      if (fail && /INSERT INTO meta/.test(q) && a[0] === 'org') throw new Error('storage failed');
      return sql.all(q, ...a);
    },
    tx: sql.tx,
  });
  s.answer({ op: 'org', set: { name: 'Org', owner: 'user_a', seats: 2, quota: null, plan: 'team', created: '', state: 'active', sub: null } });
  s.answer({ op: 'member', user: 'user_a', role: 'owner', membership: 'om_a', add: true });
  s.answer({ op: 'member', user: 'user_b', role: 'member', membership: 'om_b', add: true });
  fail = true;
  assert.throws(() => s.answer({ op: 'hand', from: 'user_a', to: 'user_b' }));
  fail = false;
  const v = s.answer({ op: 'org' });
  assert.equal(v.org!.owner, 'user_a');
  assert.deepEqual(
    v.members!.map((m) => [m.user, m.role]),
    [
      ['user_a', 'owner'],
      ['user_b', 'member'],
    ],
    'nothing of it kept',
  );
  const done = s.answer({ op: 'hand', from: 'user_a', to: 'user_b' });
  assert.deepEqual([done.ok, done.membership, done.was], [true, 'om_b', { user: 'user_a', membership: 'om_a' }]);
  assert.deepEqual(
    s.answer({ op: 'org' }).members!.map((m) => [m.user, m.role]),
    [
      ['user_a', 'admin'],
      ['user_b', 'owner'],
    ],
  );
  assert.equal(s.answer({ op: 'hand', from: 'user_a', to: 'user_b' }).ok, false, 'only the owner hands it on');
  const same = s.answer({ op: 'hand', from: 'user_b', to: 'user_b' });
  assert.deepEqual([same.ok, same.was], [true, null], 'to themselves: nothing changes');
  assert.equal(s.answer({ op: 'org' }).org!.owner, 'user_b');
});

test('invitations older than the longest an invitation stays open end the read: the rest is not read', async () => {
  const own = await person('user_oldinv');
  const org = (await own('/v1/orgs', { body: { name: 'Long lived' } })).body.id as string;
  await moga(`/v1/admin/plans/${org}`, { plan: 'team', seats: 20 });
  // more than the Hub reads, all sent 40 days ago: none can still be open
  const old = new Date(Date.now() - 40 * 86_400_000);
  for (let i = 0; i < 10_050; i++) fake.invite(`aged${i}@example.com`, org, old).state = i % 2 ? 'expired' : 'accepted';
  for (let i = 0; i < 150; i++) fake.invite(`recent${i}@example.com`, org).state = 'revoked';
  fake.invite('open@example.com', org);
  const pages = () => fake.calls.filter((c) => c.kind === 'invitations' && c.path.includes(org)).length;
  const before = pages();
  const seen = (await own(`/v1/orgs/${org}`)).body;
  assert.equal(seen.invitations_complete, true);
  assert.deepEqual(
    seen.invitations.map((i: any) => i.email),
    ['open@example.com'],
  );
  assert.equal(seen.taken, 2);
  assert.equal(pages() - before, 2, 'two pages: the recent ones, then the first page of old ones');
  assert.equal((await own(`/v1/orgs/${org}/invitations`, { body: { email: 'new@example.com' } })).status, 201);
});

test('the invitation read asks for newest first, whatever order WorkOS gives a list that names none', async (t) => {
  const own = await person('user_order');
  const org = (await own('/v1/orgs', { body: { name: 'Ordered' } })).body.id as string;
  await moga(`/v1/admin/plans/${org}`, { plan: 'team', seats: 5 });
  const old = new Date(Date.now() - 40 * 86_400_000);
  for (let i = 0; i < 150; i++) fake.invite(`gone${i}@example.com`, org, old).state = 'expired';
  fake.invite('open@example.com', org);
  fake.order('asc');
  t.after(() => fake.order('desc'));
  const seen = (await own(`/v1/orgs/${org}`)).body;
  assert.deepEqual(
    seen.invitations.map((i: any) => i.email),
    ['open@example.com'],
    'oldest first, the read would stop on the first page of old ones',
  );
  assert.ok(fake.calls.findLast((c) => c.kind === 'invitations')!.order === 'desc');
});

test('a checkout refused for WorkOS: 503 only when it is down or unreachable, any other refusal as everywhere else', async (t) => {
  const own = await person('user_paying');
  const org = (await own('/v1/orgs', { body: { name: 'Paying' } })).body.id as string;
  t.after(() => fake.down(0));
  fake.down(502);
  assert.equal((await own(`/v1/orgs/${org}/checkout`, { body: { seats: 1 } })).status, 503);
  fake.down(401);
  assert.equal((await own(`/v1/orgs/${org}/checkout`, { body: { seats: 1 } })).status, 500, "the Hub's key refused: not an outage");
  fake.down(0);
  const api = env.WORKOS_API;
  t.after(() => (env.WORKOS_API = api));
  env.WORKOS_API = 'http://127.0.0.1:1';
  assert.equal((await own(`/v1/orgs/${org}/checkout`, { body: { seats: 1 } })).status, 503, 'unreachable');
});

// ---- the seeded run -------------------------------------------------------------------------------------------------

/** A copy of a project of one organization on a socket, as a room keeps it. */
function copy(user: string, org: string) {
  // what its hello's sign-in said then: a member
  let a: Attachment = {
    id: user,
    who: { id: user, admin: false, orgs: { [org]: 'member' } },
    device: user,
  };
  const s = {
    closed: 0,
    send: () => undefined,
    close(code?: number) {
      s.closed = code ?? 1000;
    },
    serializeAttachment: (x: unknown) => void (a = structuredClone(x) as Attachment),
    deserializeAttachment: () => structuredClone(a),
  };
  return s as Socket & { closed: number };
}

const first = Number(process.env.ORG_SEED ?? 1);
const seeds = process.env.ORG_SEED ? 1 : Number(process.env.ORG_SEEDS ?? 4);
const steps = Number(process.env.ORG_STEPS ?? 30);
const MINUTE = 60_000;

for (let seed = first; seed < first + seeds; seed++) {
  test(`org seed ${seed}: revoke, re-invite, switch account, sleep, downgrade, outages and expiry keep access true`, async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const random = rng(seed);
    const pick = <T>(xs: T[]) => xs[Math.floor(random() * xs.length)]!;
    const own = await person(`user_o${seed}`);
    const users = [`user_a${seed}`, `user_b${seed}`];
    for (const u of users) await person(u);
    // the person's other organizations put the watched ones on WorkOS's first and last pages
    const filler = await orgsOf(110);
    const watched: string[] = [];
    for (let i = 0; i < 2; i++) {
      const org = (await own('/v1/orgs', { body: { name: `Watched ${i}` } })).body.id as string;
      await moga(`/v1/admin/plans/${org}`, { plan: 'team', seats: 10 });
      watched.push(org);
    }
    // in the first watched one from the start: its membership the oldest, on WorkOS's last page
    for (const u of users) {
      fake.join(u, watched[0]!);
      for (const f of filler) fake.join(u, f);
    }
    // the truth: WorkOS's membership, the Hub's roster and role; owed: WorkOS events not yet read (retried while down)
    const truth = new Map<string, Role | null>();
    const owed = new Set<string>();
    let down = false;
    const key = (u: string, o: string) => `${u} ${o}`;
    const access = (org: string) => new RoomAccess(env, { get: async () => ({ owner: org }) } as never);
    const trace: string[] = [];
    const event = async (u: string) => {
      try {
        await refreshOrgs(env, u);
        for (const k of owed) if (k.startsWith(u + ' ')) owed.delete(k);
      } catch {
        // WorkOS sends it again later
      }
    };
    for (const u of users) for (const o of watched) truth.set(key(u, o), o === watched[0] ? 'member' : null);
    for (const u of users) await event(u);
    const moves = ['invite', 'revoke', 'drop', 'downgrade', 'promote', 'outage', 'expire', 'sleep', 'switch'] as const;
    try {
      for (let step = 0; step < steps; step++) {
        const u = pick(users);
        const o = pick(watched);
        const k = key(u, o);
        const move = pick([...moves]);
        trace.push(`${step} ${move} ${u} ${watched.indexOf(o)}${down ? ' (down)' : ''}`);
        const had = truth.get(k);
        if (move === 'invite' && !had && !down) {
          fake.join(u, o);
          truth.set(k, 'member');
          owed.add(k);
          await event(u);
        } else if (move === 'revoke' && had && !down) {
          assert.equal((await own(`/v1/orgs/${o}/members/${u}`, { method: 'DELETE' })).status, 200);
          truth.set(k, null);
          owed.delete(k);
        } else if (move === 'drop' && had) {
          // ended at WorkOS (its dashboard): the Hub hears it by an event, sent again until read
          fake.drop(u, o);
          truth.set(k, null);
          owed.add(k);
          await event(u);
        } else if ((move === 'downgrade' || move === 'promote') && had && !down) {
          const role = move === 'promote' ? 'admin' : 'member';
          assert.equal(
            (
              await own(`/v1/orgs/${o}/members/${u}`, {
                method: 'PUT',
                body: { role },
              })
            ).status,
            200,
          );
          truth.set(k, role);
        } else if (move === 'outage') {
          down = !down;
          fake.down(down ? 503 : 0);
          if (!down) for (const x of users) await event(x);
        } else if (move === 'expire') t.mock.timers.tick(11 * MINUTE);
        else if (move === 'sleep') t.mock.timers.tick(3 * MINUTE);
        else if (move === 'switch') {
          // the other account signs in on this device: its own record, never the first one's
          const other = users.find((x) => x !== u)!;
          const me = await (await person(other))('/v1/me/orgs');
          if (!down)
            assert.deepEqual(
              new Set(me.body.orgs.map((x: any) => x.id).filter((x: string) => watched.includes(x))),
              new Set(watched.filter((w) => truth.get(key(other, w)))),
            );
        }
        // every person and watched organization: two copies, one writing and one only listening
        for (const x of users)
          for (const w of watched) {
            const kk = key(x, w);
            const want = truth.get(kk) ?? null;
            const room = access(w);
            const [writer, listener] = [copy(x, w), copy(x, w)];
            const said = await Promise.all([writer, listener].map((s) => room.admitted(s, s.deserializeAttachment() as Attachment)));
            const stamp = (await orgAsk(env, x, { op: 'orgs' })).orgsAt;
            const stale = !stamp || Date.now() - Date.parse(stamp) >= 10 * MINUTE;
            for (const [i, s] of [writer, listener].entries()) {
              const what = said[i] ? 'in' : s.closed === 1011 ? 'retry' : 'out';
              if (!want && (!owed.has(kk) || stale)) assert.notEqual(what, 'in', `${kk}: let in after its membership ended`);
              if (want && !owed.has(kk)) assert.notEqual(what, 'out', `${kk}: shut out for good while a member`);
              if (!down && !owed.has(kk)) assert.equal(what, want ? 'in' : 'out', `${kk}: WorkOS is up and nothing is owed`);
            }
            if (want && !owed.has(kk) && !down) assert.equal((await cached(x))[w], want, `${kk}: role`);
          }
      }
    } catch (cause) {
      throw new Error(`ORG_SEED=${seed} ORG_STEPS=${steps}\n${trace.join('\n')}`, { cause });
    } finally {
      fake.down(0);
    }
  });
}
