// MOGA gives someone an organization with no payment (hub/orgs.ts give, docs/decisions/hub.md#org-gift): made with them
// its owner and working at once, until its end. WorkOS is a stand-in here; against the Worker in this process.
import { seedPerson } from '../hub/people.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { orgAsk, orgEventAsk, session } from '../hub/space.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

/** WorkOS's organizations, memberships and invitations, in memory. */
const orgs = new Map<string, { id: string; name: string }>();
const memberships: { id: string; user_id: string; organization_id: string; status: string }[] = [];
const invitations: { id: string; email: string; organization_id: string; state: string }[] = [];
/** WorkOS's people; Dee has an account there and never signed in to this Hub. */
const people = ['ana', 'bo', 'cy', 'dee'].map((x) => ({ id: `user_${x}`, email: `${x}@example.com` }));
let refuseMembership = false;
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
    const o = { id: nextId('org'), name: b.name };
    orgs.set(o.id, o);
    return send(o, 201);
  }
  const org = /^\/organizations\/(org_\w+)$/.exec(u.pathname);
  if (org && req.method === 'PUT') return send({ ...orgs.get(org[1]!), name: b.name });
  // WorkOS answers a delete with 202 and a plain-text body, not JSON (E-C280); one already gone with 404
  if (org && req.method === 'DELETE') {
    if (!orgs.has(org[1]!)) return send({ message: 'Organization not found' }, 404);
    orgs.delete(org[1]!);
    return res.writeHead(202, { 'content-type': 'text/plain' }).end('Accepted');
  }
  if (u.pathname === '/user_management/organization_memberships' && req.method === 'POST') {
    if (refuseMembership) return send({ message: 'unavailable' }, 503);
    const m = { id: nextId('om'), user_id: b.user_id, organization_id: b.organization_id, status: 'active' };
    memberships.push(m);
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
  assert.equal((await orgAsk(env, id, { op: 'org', expected, set: { gift: { until: null } } })).ok, false);
  assert.equal((await moga('/v1/admin/plans/' + id, { until: later(2) })).status, 409);
  const paid = (await orgAsk(env, id, { op: 'org' })).org!;
  assert.deepEqual([paid.gift, paid.sub?.orderId], [null, 'order']);
});

const operations = ['give', 'repeat', 'expire', 'revoke', 'extend', 'forever', 'seats', 'denied', 'invalid'] as const;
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
  const path = '/v1/admin/plans/' + created.body.id;
  let end: string | null | undefined = later(1);
  let seats = 1;
  const seen = new Set<string>();
  for (let step = 0; step < 108; step++) {
    const op = operations[step < operations.length ? step : random() % operations.length]!;
    seen.add(op);
    const msg = JSON.stringify({ seed, step, op });
    switch (op) {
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
    const active = end === null || (end !== undefined && end > later(0));
    assert.deepEqual([got.state, got.gift?.until, got.seats], [active ? 'active' : 'suspended', end, seats], msg);
  }
  t.diagnostic(JSON.stringify({ seed, operations: [...seen] }));
});
