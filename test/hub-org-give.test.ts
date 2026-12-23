// MOGA gives someone an organization with no payment (hub/orgs.ts give, docs/decisions/hub.md#org-gift): made with them
// its owner and working at once, until its end. WorkOS is a stand-in here; against the Worker in this process.
import { beginOrg, recoverOrgs } from '../hub/org-recovery.ts';
import { seedPerson } from '../hub/people.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { orgAsk, orgEventAsk, session, type OrgProfile } from '../hub/space.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { cloudMove, cloudSave } from '../ops/cloud.ts';
import { errorCode } from '../core/error-code.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

/** WorkOS's organizations, memberships and invitations, in memory. */
const orgs = new Map<string, { id: string; name: string; external_id: string }>();
let hidden = false;
let mismatch = false;
let redirected = false;
const memberships: { id: string; user_id: string; organization_id: string; status: string }[] = [];
const invitations: { id: string; email: string; organization_id: string; state: string }[] = [];
/** WorkOS's people; Dee has an account there and never signed in to this Hub. */
const people = ['ana', 'bo', 'cy', 'dee'].map((x) => ({ id: `user_${x}`, email: `${x}@example.com` }));
let refuseMembership = false;
let loseCreate = false;
let refuseDelete = false;
function signal() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function gate() {
  return { reached: signal(), resume: signal() };
}
let pauseMembership = false;
const pauses: ReturnType<typeof gate>[] = [];
let n = 0;
/** An id as WorkOS's sort: padded, so a later one sorts after (om_000010 after om_000009, as ULIDs do). */
const nextId = (p: string) => `${p}_${String(++n).padStart(6, '0')}`;
const workos = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const b = JSON.parse(body || '{}');
  const u = new URL(req.url!, 'http://x');
  const send = (v: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
  if (req.headers.authorization !== 'Bearer sk_test') return send({ message: 'unauthorized' }, 401);
  if (u.pathname === '/organizations' && req.method === 'POST') {
    const o = { id: nextId('org'), name: b.name, external_id: b.external_id };
    orgs.set(o.id, o);
    if (loseCreate) return res.destroy();
    const pause = pauseMembership ? undefined : pauses.shift();
    if (pause) {
      pause.reached.resolve();
      await pause.resume.promise;
    }
    return send(o, 201);
  }
  if (u.pathname.startsWith('/organizations/external_id/')) {
    const found = [...orgs.values()].find((o) => o.external_id === u.pathname.split('/').pop());
    if (!found || hidden) return send({}, 404);
    if (redirected) return send({ ...found, id: 'org_other' });
    return send(mismatch ? { ...found, external_id: 'other' } : found);
  }
  const org = /^\/organizations\/(org_\w+)$/.exec(u.pathname);
  if (org && req.method === 'PUT') return send({ ...orgs.get(org[1]!), name: b.name });
  // WorkOS answers a delete with 202 and a plain-text body, not JSON (E-C280); one already gone with 404
  if (org && req.method === 'DELETE') {
    if (!orgs.has(org[1]!)) return send({ message: 'Organization not found' }, 404);
    if (refuseDelete) return send({}, 503);
    orgs.delete(org[1]!);
    return res.writeHead(202, { 'content-type': 'text/plain' }).end('Accepted');
  }
  if (u.pathname === '/user_management/organization_memberships' && req.method === 'POST') {
    if (refuseMembership) return send({ message: 'unavailable' }, 503);
    const m = { id: nextId('om'), user_id: b.user_id, organization_id: b.organization_id, status: 'active' };
    memberships.push(m);
    const pause = pauseMembership ? pauses.shift() : undefined;
    if (pause) {
      pause.reached.resolve();
      await pause.resume.promise;
    }
    return send(m, 201);
  }
  if (u.pathname === '/user_management/organization_memberships')
    return send({ data: memberships.filter((m) => m.user_id === u.searchParams.get('user_id') && orgs.has(m.organization_id)) });
  const om = /^\/user_management\/organization_memberships\/(om_\w+)$/.exec(u.pathname);
  if (om && req.method === 'DELETE') {
    const at = memberships.findIndex((m) => m.id === om[1]);
    if (at < 0) return send({ message: 'Organization membership not found' }, 404);
    memberships.splice(at, 1);
    return res.writeHead(202, { 'content-type': 'text/plain' }).end('Accepted');
  }
  if (u.pathname === '/user_management/users') return send({ data: people.filter((p) => p.email === u.searchParams.get('email')?.toLowerCase()) });
  if (u.pathname === '/user_management/invitations' && req.method === 'POST') {
    const i = { id: nextId('inv'), email: b.email, organization_id: b.organization_id, state: 'pending' };
    invitations.push(i);
    return send(i, 201);
  }
  if (u.pathname === '/user_management/invitations')
    return send({ data: invitations.filter((i) => i.organization_id === u.searchParams.get('organization_id')) });
  const inv = /^\/user_management\/invitations\/(inv_\w+)$/.exec(u.pathname);
  if (inv && req.method === 'GET') {
    const i = invitations.find((x) => x.id === inv[1]);
    return i ? send(i) : send({ message: 'Invitation not found' }, 404);
  }
  const revoke = /^\/user_management\/invitations\/(inv_\w+)\/revoke$/.exec(u.pathname);
  if (revoke)
    return send(
      Object.assign(
        invitations.find((i) => i.id === revoke[1])!,
        { state: 'revoked' },
      ),
    );
  send({ message: `no route ${req.method} ${u.pathname}` }, 404);
});
await new Promise<void>((r) => workos.listen(0, '127.0.0.1', r));
function close(server: http.Server) {
  return new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeAllConnections();
  });
}
after(() => close(workos));

const env: Env = {
  DB: d1(),
  BLOBS: r2(),
  HUB_ADMIN_TOKEN: 'secret',
  WORKOS_API_KEY: 'sk_test',
  WORKOS_API: `http://127.0.0.1:${(workos.address() as { port: number }).port}`,
};
const { server, url, pending } = await serve(env);
after(async () => {
  await close(server);
  while (pending.length) await Promise.all(pending.splice(0));
});

const tokenOf = (id: string) => `mh_${id}.${createHash('sha256').update(id).digest('hex')}`;

/** Signs a person in: their user row, and a session in their own space. */
async function person(id: string, name: string, email: string) {
  await seedPerson(env, id, name, email);
  const token = tokenOf(id);
  await session(env, id, 'login', createHash('sha256').update(token).digest('hex'));
  return async (path: string, init: { method?: string; body?: unknown; headers?: Record<string, string>; raw?: Uint8Array } = {}) => {
    const r = await fetch(`${url}${path}`, {
      method: init.method ?? (init.body || init.raw ? 'POST' : 'GET'),
      headers: { authorization: `Bearer ${token}`, ...init.headers },
      body: (init.raw as BodyInit | undefined) ?? (init.body ? JSON.stringify(init.body) : undefined),
    });
    return { status: r.status, body: (await r.json()) as any };
  };
}
const ana = await person('user_ana', 'Ana', 'ana@example.com');
const bo = await person('user_bo', 'Bo', 'bo@example.com');
const cy = await person('user_cy', 'Cy', 'cy@example.com');
const moga = (path: string, body?: unknown, method = 'PUT') =>
  fetch(`${url}${path}`, { method, headers: { authorization: 'Bearer secret' }, ...(body ? { body: JSON.stringify(body) } : {}) }).then(async (r) => ({
    status: r.status,
    body: (await r.json()) as any,
  }));
const give = (body: unknown) => moga('/v1/admin/orgs', body, 'POST');
const later = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

/** Bo accepts the invitation WorkOS emailed: WorkOS makes the membership. */
function accept(email: string, user: string) {
  const i = invitations.find((x) => x.email === email && x.state === 'pending')!;
  i.state = 'accepted';
  memberships.push({ id: nextId('om'), user_id: user, organization_id: i.organization_id, status: 'active' });
}

test('given by email: they own it, it works at once, unpaid, and they invite people themselves', async () => {
  const until = later(30);
  const r = await give({ owner: 'Bo@example.com', name: 'Gift', seats: 3, until });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([r.body.owner, r.body.state, r.body.plan, r.body.seats, r.body.billing, r.body.gift], ['user_bo', 'active', 'team', 3, null, { until }]);
  assert.ok(r.body.quota > 0);
  const id = r.body.id as string;
  assert.deepEqual(
    (await bo('/v1/me/orgs')).body.orgs.map((o: any) => [o.id, o.role, o.state]),
    [[id, 'owner', 'active']],
  );
  assert.equal((await bo('/v1/projects', { body: { name: 'Film', space: id } })).status, 201);
  assert.equal((await bo(`/v1/orgs/${id}/invitations`, { body: { email: 'cy@example.com' } })).status, 201);
  accept('cy@example.com', 'user_cy');
  assert.deepEqual(
    (await cy('/v1/me/orgs')).body.orgs.map((o: any) => [o.id, o.role]),
    [[id, 'member']],
  );
  // a retry makes no second one, at WorkOS either
  const count = orgs.size;
  const again = await give({ owner: 'user_bo', name: 'Gift' });
  assert.equal(again.status, 409);
  assert.match(again.body.error, new RegExp(id));
  assert.equal(orgs.size, count);
});

test('hub_plan changes the seats and keeps the end; a new end, or the plan taken away', async () => {
  const until = later(10);
  const id = (await give({ owner: 'user_ana', name: 'Ten days', until })).body.id as string;
  const plan = (body: unknown) => moga(`/v1/admin/plans/${id}`, body);
  assert.deepEqual((await plan({ plan: 'team', seats: 4 })).body.gift, { until });
  assert.deepEqual((await plan({ until: null })).body.gift, { until: null });
  assert.equal((await plan({ until: later(-1) })).status, 400);
  assert.equal((await plan({ until: 'soon' })).status, 400);
  const off = (await plan({ plan: null })).body;
  assert.deepEqual([off.state, off.gift], ['suspended', null]);
  assert.equal((await plan({ until: later(5) })).status, 400, 'nothing given to end');
  const mine = (await ana('/v1/me/orgs')).body.orgs.find((o: any) => o.id === id);
  assert.deepEqual([mine.state, mine.quota], ['suspended', 0], 'nothing new is kept');
  assert.equal((await ana(`/v1/orgs/${id}/invitations`, { body: { email: 'cy@example.com' } })).status, 402);
  const back = (await plan({ plan: 'team', until: later(5) })).body;
  assert.equal(back.state, 'active');
});

test('refused: not staff, nobody signed in with that email, seats or an end that make no sense', async () => {
  const count = orgs.size;
  assert.equal((await ana('/v1/admin/orgs', { body: { owner: 'user_ana', name: 'Mine' } })).status, 403);
  assert.equal((await fetch(`${url}/v1/admin/orgs`, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await moga('/v1/admin/orgs', undefined, 'GET')).status, 405);
  const never = await give({ owner: 'dee@example.com', name: 'X' });
  assert.equal(never.status, 404);
  assert.match(never.body.error, /sign in to MOGA once/);
  for (const bad of [
    { owner: 'user_ana', name: '' },
    { owner: 'user_ana', name: 'X', seats: 0 },
    { owner: 'user_ana', name: 'X', seats: 1.5 },
    { owner: 'user_ana', name: 'X', plan: 'enterprise', seats: 2 },
    { owner: 'user_ana', name: 'X', plan: 'toString' },
    { owner: 'user_ana', name: 'X', until: later(-1) },
  ])
    assert.equal((await give(bad)).status, 400, JSON.stringify(bad));
  assert.equal(orgs.size, count, 'nothing made at WorkOS');
});

test('hub_org_give gives one as the person who runs the Hub', async (t) => {
  const previous = { ...process.env };
  const project = tmpProject();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  t.after(() => {
    for (const key of ['MOGA_HOME', 'MOGA_HUB_URL', 'MOGA_HUB_TOKEN']) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    for (const dir of [project, home]) fs.rmSync(dir, { recursive: true, force: true });
  });
  process.env.MOGA_HOME = home;
  process.env.MOGA_HUB_URL = url;
  process.env.MOGA_HUB_TOKEN = 'secret';
  const r = (await registry.run('hub_org_give', { owner: 'cy@example.com', name: 'From the CLI', seats: 2 }, createContext(project))) as any;
  assert.deepEqual([r.owner, r.state, r.seats, r.gift], ['user_cy', 'active', 2, { until: null }]);
});

test('a save an organization refuses once its gift ended or its plan was taken back says it is suspended, never full', async (t) => {
  const previous = { ...process.env };
  const project = tmpProject();
  const other = tmpProject();
  const own = tmpProject();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  t.after(() => {
    for (const key of ['MOGA_HOME', 'MOGA_HUB_URL', 'MOGA_HUB_TOKEN']) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
    for (const dir of [project, other, own, home]) fs.rmSync(dir, { recursive: true, force: true });
  });
  const eve = await person('user_eve', 'Eve', 'eve@example.com');
  process.env.MOGA_HOME = home;
  process.env.MOGA_HUB_URL = url;
  process.env.MOGA_HUB_TOKEN = tokenOf('user_eve');
  const until = later(1);
  const org = (await give({ owner: 'user_eve', name: 'Ends', until })).body.id as string;
  const saved = await cloudSave(project, 'Film', { space: org });
  const mine = (await cloudSave(own, 'Own')).project;

  const refusals = async (why: string) => {
    fs.writeFileSync(path.join(project, 'note.txt'), why);
    for (const [what, save] of [
      ['a change', () => cloudSave(project, 'Film')],
      ['a new project', () => cloudSave(other, 'Second', { space: org })],
      ['a project moved in', () => cloudMove(own, org, mine)],
    ] as const) {
      const e = await save().then(
        () => assert.fail(`${why}: ${what} was kept`),
        (x: unknown) => x as Error,
      );
      assert.equal(errorCode(e)?.code, 'cloud/org_suspended', `${why}: ${what}: ${e.message}`);
      assert.doesNotMatch(e.message, /delete|free some|MB/, `${why}: ${what}`);
    }
    const listed = (await eve(`/v1/me/projects?space=${org}`)).body.projects;
    assert.deepEqual(
      listed.map((p: any) => [p.id, p.latest?.id ?? p.latest]),
      [[saved.project, saved.snapshot]],
      `${why}: what it held stays as it was`,
    );
  };
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(until) + 1000 });
  await refusals('the gift ended');
  t.mock.timers.reset();
  await moga(`/v1/admin/plans/${org}`, { plan: null });
  await refusals('the plan was taken back');

  // given again, the same save goes in; one past the room it has is still said as full
  await moga(`/v1/admin/plans/${org}`, { plan: 'team' });
  await cloudSave(project, 'Film');
  await moga(`/v1/admin/orgs/${org}`, { quota: 1 });
  fs.writeFileSync(path.join(project, 'note.txt'), 'more');
  await assert.rejects(cloudSave(project, 'Film'), (e) => errorCode(e)?.code === 'cloud/full');
});

test('membership failure releases the name and removes the empty WorkOS organization', async () => {
  const body = { owner: 'user_ana', name: 'Retry' };
  const count = orgs.size;
  refuseMembership = true;
  try {
    assert.ok((await give(body)).status >= 400);
  } finally {
    refuseMembership = false;
  }
  assert.equal(orgs.size, count);
  assert.equal((await give(body)).status, 201);
});

test('two staff gifts race, then a payment wins over a stale plan edit', async () => {
  const name = 'Race';
  const results = await Promise.all(['user_ana', 'ana@example.com'].map((owner) => give({ owner, name, until: later(1) })));
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal([...orgs.values()].filter((o) => o.name === name).length, 1);
  const id = results.find((r) => r.status === 201)!.body.id;
  const expected = (await orgAsk(env, id, { op: 'org' })).org!;
  const now = later(0);
  const event = {
    dedupKey: 'paid',
    eventType: 'subscription.activated',
    kind: 'subscription',
    months: null,
    originOrderId: null,
    mode: 'test',
    orderId: 'order',
    externalId: 'x',
    seats: 3,
    interval: 'monthly',
    plan: 'team',
    periodEnd: later(30),
    eventAt: now,
    now,
  } as const;
  const answers = await Promise.all([orgEventAsk(env, id, event), orgEventAsk(env, id, event)]);
  assert.deepEqual(answers.map((a) => a.billingOutcome).sort(), ['applied', 'duplicate']);
  const late = { ...event, dedupKey: 'late', eventAt: later(-1), eventType: 'subscription.canceled', seats: 9 };
  assert.equal((await orgEventAsk(env, id, late)).billingOutcome, 'stale');
  assert.equal((await orgAsk(env, id, { op: 'org', expected, change: { gift: { until: null } } })).ok, false);
  assert.equal((await moga('/v1/admin/plans/' + id, { until: later(2) })).status, 409);
  // A delayed journal acknowledgement must never undo a subsequent payment.
  await env.DB.prepare('INSERT INTO org_creates(token, due) VALUES (?, 0)').bind(orgs.get(id)!.external_id).run();
  await recoverOrgs(env);
  assert.ok(orgs.has(id));
  const paid = (await orgAsk(env, id, { op: 'org' })).org!;
  assert.deepEqual([paid.gift, paid.sub?.orderId, paid.seats, paid.state], [null, 'order', 3, 'active']);
});

for (const fault of ['lost create response', 'failed delete', 'profile write', 'lost profile response', 'activation write', 'lost activation response']) {
  test(`gift retry after ${fault}`, async () => {
    const body = { owner: 'user_bo', name: fault };
    const spaces = env.SPACES!;
    let injected = false;
    loseCreate = fault === 'lost create response';
    refuseDelete = refuseMembership = fault === 'failed delete';
    env.SPACES = {
      idFromName: (name) => spaces.idFromName(name),
      get: (id) => ({
        fetch: async (req) => {
          const ask = (await req.clone().json()) as { op: string; change?: { state?: string } };
          if (ask.op === 'org' && ask.change?.state === (fault.includes('profile') ? 'pending' : 'active')) {
            injected = true;
            if (fault === 'lost activation response' || fault === 'lost profile response') await spaces.get(id).fetch(req);
            throw new Error(fault);
          }
          return spaces.get(id).fetch(req);
        },
      }),
    };
    try {
      assert.ok((await give(body)).status >= 400);
    } finally {
      loseCreate = refuseDelete = refuseMembership = false;
      env.SPACES = spaces;
    }
    const failed = [...orgs.values()].filter((o) => o.name === fault);
    assert.equal(failed.length, 1);
    const id = failed[0]!.id;
    const persisted = fault.includes('activation') || fault === 'lost profile response';
    assert.equal(injected, persisted || fault === 'profile write');
    assert.equal((await orgAsk(env, id, { op: 'org' })).org?.state, persisted ? (fault === 'lost activation response' ? 'active' : 'pending') : undefined);
    assert.equal((await give(body)).status, persisted ? 409 : 201);
    assert.equal([...orgs.values()].filter((o) => o.name === fault).length, persisted ? 1 : 2);
    const day = 86_400_000;
    const now = Date.now();
    const sweep = (days: number) => recoverOrgs({ ...env }, now + days * day);
    try {
      hidden = true;
      await sweep(2);
      hidden = false;
      mismatch = true;
      await sweep(3);
      mismatch = false;
      refuseDelete = true;
      await sweep(4);
      refuseDelete = false;
      orgs.set('org_other', { id: 'org_other', name: fault, external_id: 'other' });
      redirected = true;
      await sweep(5);
      assert.ok(orgs.has('org_other'));
      assert.ok(orgs.has(id));
    } finally {
      orgs.delete('org_other');
      hidden = mismatch = redirected = refuseDelete = false;
    }
    await sweep(6);
    assert.equal(orgs.has(id), persisted);
    assert.equal([...orgs.values()].filter((o) => o.name === fault).length, 1);
    if (!persisted) assert.equal((await orgAsk(env, id, { op: 'org', expected: null, change: { state: 'pending' } })).ok, false);
    await sweep(7);
    await sweep(38);
    assert.equal((await env.DB.prepare('SELECT count(*) AS n FROM org_creates').first())?.n, 0);
  });
}

async function race(name: string, ms: number, firstA: boolean, tick: (ms: number) => void, membership = false) {
  const body = { owner: 'user_ana', name };
  const a = gate(),
    b = gate();
  pauseMembership = membership;
  pauses.push(a);
  const spaces = env.SPACES!;
  const left = give(body);
  try {
    await Promise.race([a.reached.promise, left.then(() => assert.fail('A never reached WorkOS'))]);
    tick(ms);
    const takeover = ms >= 300000;
    if (takeover) pauses.push(b);
    // Before expiry B is refused immediately. Hold that reply to exercise A returning first too.
    if (!takeover && firstA)
      env.SPACES = {
        idFromName: (name) => spaces.idFromName(name),
        get: (id) => ({
          fetch: async (req) => {
            const response = await spaces.get(id).fetch(req);
            if (id === body.owner && ((await response.clone().json()) as { ok?: boolean }).ok === false) {
              b.reached.resolve();
              await b.resume.promise;
            }
            return response;
          },
        }),
      };
    const right = give(body);
    if (takeover || firstA) await Promise.race([b.reached.promise, right.then(() => assert.fail('B never reached the barrier'))]);
    if (!firstA) {
      b.resume.resolve();
      await right;
    }
    a.resume.resolve();
    await left;
    if (takeover && firstA) {
      assert.equal((await orgAsk(env, body.owner, { op: 'orgs', giftClaim: { name, token: 'probe' } })).ok, false, 'B still holds the name');
    }
    b.resume.resolve();
    const results = await Promise.all([left, right]);
    const ids = [...orgs.values()].filter((o) => o.name === name).map((o) => o.id);
    const states = await Promise.all(ids.map(async (id) => (await orgAsk(env, id, { op: 'org' })).org?.state));
    assert.deepEqual(states, ['active'], JSON.stringify({ ms, firstA, states, status: results.map((r) => r.status) }));
    assert.deepEqual(
      results.map((r) => r.status),
      takeover ? [409, 201] : [201, 409],
    );
    assert.equal(ids[0], results[takeover ? 1 : 0]!.body.id);
    const claim = { name, token: 'next' };
    assert.ok((await orgAsk(env, body.owner, { op: 'orgs', giftClaim: claim })).ok);
    await orgAsk(env, body.owner, { op: 'orgs', giftClaim: { ...claim, release: true } });
  } finally {
    a.resume.resolve();
    b.resume.resolve();
    env.SPACES = spaces;
    pauseMembership = false;
    pauses.length = 0;
  }
}

for (const ms of [299999, 300000, 300001])
  for (const firstA of [false, true])
    test(`late WorkOS response ${ms}ms A first=${firstA}`, async (t) => {
      t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
      await race(`Boundary-${ms}-${firstA}`, ms, firstA, (n) => t.mock.timers.tick(n));
    });

test('membership returns after another gift finished', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  await race('Membership', 300000, false, (n) => t.mock.timers.tick(n), true);
});

test('expired gifts cannot reclaim a free name', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const body = { owner: 'user_cy', name: 'Abandoned' };
  const count = orgs.size;
  const loops = Number(process.env.GIFT_LOOPS ?? 2);
  for (let i = 1; i <= loops; i++) {
    const pause = gate();
    pauses.push(pause);
    const request = give(body);
    await Promise.race([pause.reached.promise, request.then(() => assert.fail('missing WorkOS request'))]);
    t.mock.timers.tick(300000);
    pause.resume.resolve();
    assert.equal((await request).status, 409);
    assert.equal(orgs.size, count);
    if (i % 25 === 0) {
      for (const srv of [workos, server]) {
        srv.closeIdleConnections();
        assert.equal(await new Promise<number>((resolve, reject) => srv.getConnections((err, n) => (err ? reject(err) : resolve(n)))), 0);
      }
      await new Promise<void>((done) => setTimeout(done, 15));
      const before = process.memoryUsage().heapUsed;
      global.gc?.();
      t.diagnostic(JSON.stringify({ i, before, after: process.memoryUsage().heapUsed, resources: process.getActiveResourcesInfo() }));
    }
  }
  assert.equal((await give(body)).status, 201);
});

const operations = ['give', 'repeat', 'expire', 'revoke', 'extend', 'forever', 'seats', 'denied', 'invalid', 'timeout', 'interleave'] as const;
test('gift monkey, replay with GIFT_SEED', async (t) => {
  const seed = Number(process.env.GIFT_SEED ?? 2266);
  let x = seed >>> 0;
  const random = () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0);
  const start = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now: start });
  const owner = 'user_ana',
    name = 'Monkey';
  const created = await give({ owner, name, until: later(1) });
  assert.equal(created.status, 201);
  const mover = (await ana('/v1/projects', { body: { name: 'Mover' } })).body.id as string;
  const path = '/v1/admin/plans/' + created.body.id;
  let end: string | null | undefined = later(1);
  let seats = 1;
  const seen = new Set<string>();
  for (let step = 0; step < 108; step++) {
    const op = operations[step < operations.length ? step : random() % operations.length]!;
    seen.add(op);
    const msg = JSON.stringify({ seed, step, op });
    switch (op) {
      case 'timeout':
      case 'interleave':
        await race('Monkey-' + step, op === 'timeout' ? 299999 : 300000 + (random() % 2), random() < 0x80000000, (n) => t.mock.timers.tick(n));
        break;
      case 'give':
        end = later(1);
        assert.equal((await moga(path, { plan: 'team', until: end })).status, 200, msg);
        break;
      case 'repeat':
        assert.equal((await give({ owner, name })).status, 409, msg);
        break;
      case 'expire':
        t.mock.timers.tick(86400000);
        break;
      case 'revoke':
        assert.equal((await moga(path, { plan: null })).status, 200, msg);
        end = undefined;
        break;
      case 'extend':
      case 'forever': {
        const until = op === 'forever' ? null : later(1);
        assert.equal((await moga(path, { until })).status, end === undefined ? 400 : 200, msg);
        if (end !== undefined) end = until;
        break;
      }
      case 'seats':
        seats = random() % 2 ? 1000 : 1;
        assert.equal((await moga(path, { seats })).status, 200, msg);
        break;
      case 'denied':
        assert.equal((await ana(path, { method: 'PUT', body: { plan: 'team' } })).status, 403, msg);
        break;
      case 'invalid':
        for (const body of [{ until: later(0) }, { until: ['2032-01-01'] }, { seats: 1001 }, { seats: 1.5 }])
          assert.equal((await moga(path, body)).status, 400, msg);
        break;
    }
    const got = (await moga(path, undefined, 'GET')).body;
    const active: boolean = end === null || (end !== undefined && end > later(0));
    assert.deepEqual([got.state, got.gift?.until, got.seats], [active ? 'active' : 'suspended', end, seats], msg);
    // something new goes in while it works; else it is refused as suspended, never as full
    const into = [
      [201, await ana('/v1/projects', { body: { name: msg, space: created.body.id } })],
      [200, await ana(`/v1/projects/${mover}/move`, { body: { space: created.body.id } })],
    ] as const;
    for (const [ok, r] of into) assert.deepEqual([r.status, r.body.closed], active ? [ok, undefined] : [413, 'suspended'], msg);
    if (active) assert.equal((await ana(`/v1/projects/${mover}/move`, { body: { space: owner } })).status, 200, msg);
  }
  t.diagnostic(JSON.stringify({ seed, operations: [...seen] }));
});

test('organization recovery monkey drains a backlog after faults stop', async (t) => {
  const seed = Number(process.env.GIFT_SEED ?? 2266);
  let x = seed >>> 0;
  const random = () => (x = (Math.imul(x, 1664525) + 1013904223) >>> 0);
  const actions = ['create', 'commit', 'miss', 'deleteFailure', 'sweep', 'restart', 'lateWrite'] as const;
  let worker = { ...env, DB: d1() };
  const ids: string[] = [];
  const kept = new Set(orgs.keys());
  const create = async () => {
    const id = nextId('org');
    const external_id = await beginOrg(worker);
    ids.push(id);
    orgs.set(id, { id, external_id, name: 'Same' });
  };
  const day = 86_400_000;
  let now = Date.now() + 2 * day;
  const sweep = async () => recoverOrgs(worker, (now += day));
  for (let i = 0; i < 18; i++) await create();
  await sweep();
  assert.equal(ids.filter((id) => orgs.has(id)).length, 2);
  for (let step = 0; step < 64; step++) {
    const op = actions[step] ?? actions[random() % actions.length]!;
    const msg = JSON.stringify({ seed, step, op });
    if (op === 'create') await create();
    else if (op === 'restart') worker = { ...env, DB: worker.DB };
    else if (op === 'commit' || op === 'lateWrite') {
      const id = op === 'commit' ? ids.at(-1)! : ids[random() % ids.length]!;
      const saved = await orgAsk(worker, id, { op: 'org', expected: null, change: { state: 'pending', owner: 'user_bo' } });
      if (saved.org) kept.add(id);
    } else {
      try {
        hidden = op === 'miss';
        refuseDelete = op === 'deleteFailure';
        await sweep();
      } finally {
        hidden = refuseDelete = false;
      }
    }
    for (const id of kept) assert.ok(orgs.has(id), msg);
  }
  for (let i = 0; i < 8; i++) {
    now += 31 * day;
    await sweep();
  }
  assert.deepEqual(new Set(orgs.keys()), kept);
  assert.equal((await worker.DB.prepare('SELECT count(*) AS n FROM org_creates').first())?.n, 0);
  t.diagnostic(JSON.stringify({ seed, actions }));
});

test('ordinary creation needs an atomic owner write, and an old space cannot authorize deletion or a stale update', async (t) => {
  const spaces = env.SPACES!;
  const warnings = t.mock.method(console, 'warn', () => {});
  env.SPACES = {
    idFromName: (name) => spaces.idFromName(name),
    get: (id) => ({
      fetch: async (req) => {
        const a = (await req.clone().json()) as { op: string; set?: Partial<OrgProfile> };
        // Before gifts an org request only read the profile or merged set, ignoring every other field.
        if (a.op === 'org') return Response.json(await orgAsk({ ...env, SPACES: spaces }, String(id), { op: 'org', set: a.set }));
        return spaces.get(id).fetch(req);
      },
    }),
  };
  const day = 86_400_000;
  const now = Date.now() + 2 * day;
  let id: string;
  try {
    {
      const paid = { id: 'org_existing' };
      const before = (await orgAsk(env, paid.id, { op: 'org', set: { state: 'active', seats: 3 } })).org!;
      const reply = await orgAsk(env, paid.id, { op: 'org', expected: { ...before, state: 'pending' }, change: { seats: 100 } });
      assert.equal(reply.ok, undefined);
      assert.deepEqual(reply.org, before);
    }
    const r = await cy('/v1/orgs', { body: { name: 'Rolling upgrade' } });
    assert.equal(r.status, 409);
    id = [...orgs.values()].find((o) => o.name === 'Rolling upgrade')!.id;
    assert.equal((await orgAsk(env, id, { op: 'org' })).org, null);
    await recoverOrgs(env, now);
    assert.ok(orgs.has(id));
    assert.ok(warnings.mock.callCount());
  } finally {
    env.SPACES = spaces;
  }
  const noAudit = {
    ...env,
    SPACES: {
      idFromName: (name: string) => spaces.idFromName(name),
      get: (key: unknown) => (key === spaces.idFromName('moga') ? { fetch: async () => Response.json({}) } : spaces.get(key)),
    },
  };
  await recoverOrgs(noAudit, now + day);
  assert.ok(orgs.has(id), 'missing audit acknowledgement must prevent deletion');
  await Promise.all([recoverOrgs(env, now + 2 * day), recoverOrgs(env, now + 2 * day)]);
  assert.equal(orgs.has(id), false);
  assert.equal((await env.DB.prepare("SELECT count(*) AS n FROM audit WHERE target = ? AND action = 'org_recovery_delete_attempt'").bind(id).first())?.n, 1);
  await assert.rejects(orgAsk(env, id, { op: 'org', set: { owner: 'user_cy', state: 'pending' } }), /expired/);
  const r = await cy('/v1/orgs', { body: { name: 'After upgrade' } });
  assert.equal(r.status, 201);
  const saved = await orgAsk(env, r.body.id, { op: 'org' });
  assert.equal(saved.org?.state, 'pending');
  assert.deepEqual(
    saved.members?.map((m) => [m.user, m.role]),
    [['user_cy', 'owner']],
  );
});

test('404 retention includes the last millisecond before 30 days and survives Worker replacement', async () => {
  const worker = {
    ...env,
    DB: d1(':memory:', (db, migration) => {
      if (migration.startsWith('0033')) {
        assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name='legacy_chunks'").get());
        assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='org_creates'").get(), undefined);
      }
    }),
  };
  const token = await beginOrg(worker);
  const day = 86_400_000;
  const first = Date.now() + 2 * day;
  await recoverOrgs(worker, first);
  const row = () => worker.DB.prepare('SELECT missing_since FROM org_creates WHERE token = ?').bind(token).first();
  await recoverOrgs({ ...worker }, first + 30 * day - 1);
  assert.equal((await row())?.missing_since, first);
  // Another attempt at the exact boundary, independent of the daily schedule.
  await worker.DB.prepare('UPDATE org_creates SET due = 0').run();
  await recoverOrgs({ ...worker }, first + 30 * day);
  assert.equal(await row(), null);
});

test('stalled spaces consume at most one minute per sweep and late replies cannot start deletes', async (t) => {
  const day = 86_400_000;
  const now = Date.now() + 2 * day;
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  const warnings = t.mock.method(console, 'warn', () => {});
  const resume = signal();
  const worker = {
    ...env,
    DB: d1(),
    SPACES: {
      idFromName: (name: string) => name,
      get: () => ({
        fetch: async () => {
          await resume.promise;
          return Response.json({ ok: true, seq: 1 });
        },
      }),
    },
  };
  const seen: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const token = url.split('/').pop()!;
    seen.push(init.method ?? token);
    return Response.json({ id: 'org_' + token, external_id: token });
  });
  for (let i = 0; i < 17; i++) await worker.DB.prepare('INSERT INTO org_creates(token, due) VALUES (?, ?)').bind(String(i), i).run();
  for (let run = 0; run < 3; run++) {
    const sweep = recoverOrgs(worker, now + run * day);
    for (let i = 0; i < 6; i++) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      t.mock.timers.tick(10_000);
    }
    await sweep;
  }
  resume.resolve();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(
    seen.slice(0, 17),
    Array.from({ length: 17 }, (_, i) => String(i)),
  );
  assert.equal(seen.length, 18);
  assert.equal(warnings.mock.callCount(), 18);
});
