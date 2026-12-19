// Organizations on MOGA Hub (hub/orgs.ts, docs/decisions/hub.md#organizations): a space several people share, its
// members and invitations kept by WorkOS (a stand-in here), its roles, seats and quota by its space. Against the Worker
// in this process.
import { seedPerson } from '../hub/people.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, createHmac } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { Room, type FromRoom, type ToRoom } from '../hub/room.ts';
import { memoryStore } from '../hub/room-share.ts';
import { session } from '../hub/space.ts';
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
after(() => workos.close());

const env: Env = {
  DB: d1(),
  BLOBS: r2(),
  HUB_ADMIN_TOKEN: 'secret',
  WORKOS_API_KEY: 'sk_test',
  WORKOS_API: `http://127.0.0.1:${(workos.address() as { port: number }).port}`,
};
const { server, url } = await serve(env);
after(() => server.close());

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
const moga = (path: string, body: unknown) =>
  fetch(`${url}${path}`, { method: 'PUT', headers: { authorization: 'Bearer secret' }, body: JSON.stringify(body) }).then(async (r) => (await r.json()) as any);

/** Bo accepts the invitation WorkOS emailed: WorkOS makes the membership. */
function accept(email: string, user: string) {
  const i = invitations.find((x) => x.email === email && x.state === 'pending')!;
  i.state = 'accepted';
  memberships.push({ id: nextId('om'), user_id: user, organization_id: i.organization_id, status: 'active' });
}

/** A one-file save of `bytes` into project `id`, as a cloud save sends it. */
async function save(as: typeof ana, id: string, bytes: Uint8Array) {
  const hash = createHash('sha256').update(bytes).digest('hex');
  await as(`/v1/chunks/sha256-${hash}`, { method: 'PUT', raw: bytes });
  const moga = new TextEncoder().encode('{}');
  const mh = createHash('sha256').update(moga).digest('hex');
  await as(`/v1/chunks/sha256-${mh}`, { method: 'PUT', raw: moga });
  const file = (h: string, size: number) => ({ size, sha256: `sha256-${h}`, chunks: [`sha256-${h}`] });
  return as(`/v1/projects/${id}/snapshots`, {
    body: { manifest: { format: 1, name: 'p', files: { 'moga.json': file(mh, 2), 'clip.bin': file(hash, bytes.length) } } },
  });
}

test('an organization: made by its owner, paid by the seat, invitations by WorkOS, a member once they accept', async () => {
  const made = await ana('/v1/orgs', { body: { name: 'Studio A' } });
  assert.equal(made.status, 201);
  const org = made.body.id as string;
  assert.deepEqual(
    {
      owner: made.body.owner,
      state: made.body.state,
      seats: made.body.seats,
      quota: made.body.quota,
      checkout: made.body.checkout,
      members: made.body.members.map((m: any) => [m.name, m.role]),
    },
    { owner: 'user_ana', state: 'pending', seats: 0, quota: 0, checkout: null, members: [['Ana', 'owner']] },
  );
  // none is free: it is pending, no one is invited, nothing is kept, until its seats are paid for
  assert.equal((await ana(`/v1/orgs/${org}/invitations`, { body: { email: 'bo@example.com' } })).status, 402);
  // one unpaid organization at a time
  const second = await ana('/v1/orgs', { body: { name: 'Studio B' } });
  assert.equal(second.status, 409);
  assert.match(second.body.error, /waiting to be paid for/);
  const paid = await moga(`/v1/admin/plans/${org}`, { plan: 'team', seats: 3 });
  assert.deepEqual([paid.quota, paid.state], [300 * 1024 ** 3, 'active'], 'Team: 100 GB a seat, pooled; paid, it opens');
  assert.deepEqual(
    (await ana('/v1/me/orgs')).body.orgs.map((o: any) => [o.name, o.role]),
    [['Studio A', 'owner']],
  );

  assert.equal((await ana(`/v1/orgs/${org}/invitations`, { body: { email: 'bo@example.com' } })).status, 201);
  assert.equal((await ana(`/v1/orgs/${org}/invitations`, { body: { email: 'cy@example.com' } })).status, 201);
  const full = await ana(`/v1/orgs/${org}/invitations`, { body: { email: 'dee@example.com' } });
  assert.equal(full.status, 409, 'members and open invitations take the 3 seats');
  assert.match(full.body.error, /all 3 seats are taken/);
  // taking an invitation back frees its seat
  const cyInvite = invitations.find((i) => i.email === 'cy@example.com')!.id;
  assert.equal((await ana(`/v1/orgs/${org}/invitations/${cyInvite}`, { method: 'DELETE' })).body.taken, 2);

  // not in it yet: Bo cannot see it
  assert.equal((await bo(`/v1/orgs/${org}`)).status, 404);
  accept('bo@example.com', 'user_bo');
  assert.deepEqual(
    (await bo('/v1/me/orgs')).body.orgs.map((o: any) => [o.name, o.role]),
    [['Studio A', 'member']],
  );
  assert.equal((await bo(`/v1/orgs/${org}`)).body.members.length, 2);
  // a member does not invite; an admin does
  assert.equal((await bo(`/v1/orgs/${org}/invitations`, { body: { email: 'cy@example.com' } })).status, 403);
  assert.equal((await ana(`/v1/orgs/${org}/members/user_bo`, { method: 'PUT', body: { role: 'admin' } })).status, 200);
  assert.equal((await bo(`/v1/orgs/${org}/invitations`, { body: { email: 'cy@example.com' } })).status, 201);
  // only the owner hands it on
  assert.equal((await bo(`/v1/orgs/${org}/members/user_bo`, { method: 'PUT', body: { role: 'owner' } })).status, 403);

  // MOGA gives it more seats
  assert.equal((await moga(`/v1/admin/orgs/${org}`, { seats: 5 })).quota, 500 * 1024 ** 3);
});

test("an organization's projects: its members work on them, its space counts them, a project moves in and out", async () => {
  const org = (await ana('/v1/me/orgs')).body.orgs[0].id as string;
  // Bo makes a project in the organization; Ana, a member too, sees it; Cy, outside, does not
  const p = (await bo('/v1/projects', { body: { name: 'Launch film', space: org } })).body;
  assert.equal(p.space, org);
  assert.equal((await save(bo, p.id, new Uint8Array(3000).fill(1))).status, 201);
  const listed = (await ana(`/v1/me/projects?space=${org}`)).body;
  assert.deepEqual(
    listed.projects.map((x: any) => x.name),
    ['p'],
  );
  assert.equal(listed.used, 3002, "counted in the organization's space");
  assert.equal((await ana('/v1/me/projects')).body.used, 0, "not in Ana's own");
  assert.equal((await cy(`/v1/me/projects?space=${org}`)).status, 404);
  assert.equal((await cy(`/v1/projects/${p.id}/snapshots`, { body: {} })).status, 403);
  assert.equal((await cy('/v1/projects', { body: { name: 'x', space: org } })).status, 403);

  // Ana moves a project of her own in: its bytes now count there
  const mine = (await ana('/v1/projects', { body: { name: 'Teaser' } })).body;
  await save(ana, mine.id, new Uint8Array(500).fill(2));
  assert.equal((await ana('/v1/me/projects')).body.used, 502);
  assert.equal((await ana(`/v1/projects/${mine.id}/move`, { body: { space: org } })).body.space, org);
  assert.equal((await ana('/v1/me/projects')).body.used, 0);
  assert.equal((await ana(`/v1/me/projects?space=${org}`)).body.used, 3002 + 500, 'moga.json is the same content, counted once');
  // taking it out needs an admin: Bo is one, a plain member is not
  await ana(`/v1/orgs/${org}/members/user_bo`, { method: 'PUT', body: { role: 'member' } });
  assert.equal((await bo(`/v1/projects/${mine.id}/move`, { body: { space: 'user_bo' } })).status, 403);
  assert.equal((await ana(`/v1/projects/${mine.id}/move`, { body: { space: 'user_ana' } })).status, 200);

  // a member's save fills the organization's quota, not their own
  await moga(`/v1/admin/orgs/${org}`, { quota: 5000 });
  const over = await save(bo, p.id, new Uint8Array(4000).fill(3));
  assert.equal(over.status, 413);
  assert.equal(over.body.quota, 5000);
  await moga(`/v1/admin/orgs/${org}`, { quota: null });
});

test('leaving, removing, and deleting an organization once it owns nothing', async () => {
  const org = (await ana('/v1/me/orgs')).body.orgs[0].id as string;
  assert.equal((await ana(`/v1/orgs/${org}/members/user_ana`, { method: 'DELETE' })).status, 409, 'the owner hands it on first');
  assert.deepEqual((await bo(`/v1/orgs/${org}/members/user_bo`, { method: 'DELETE' })).body, { left: org });
  assert.deepEqual((await bo('/v1/me/orgs')).body.orgs, []);
  assert.equal((await bo(`/v1/me/projects?space=${org}`)).status, 404, 'gone with the membership');
  const del = await ana(`/v1/orgs/${org}`, { method: 'DELETE' });
  assert.equal(del.status, 409, 'it still owns a project');
  const { projects } = (await ana(`/v1/me/projects?space=${org}`)).body;
  for (const x of projects) await ana(`/v1/projects/${x.id}`, { method: 'DELETE' });
  assert.deepEqual((await ana(`/v1/orgs/${org}`, { method: 'DELETE' })).body, { id: org, deleted: true });
  assert.deepEqual((await ana('/v1/me/orgs')).body.orgs, []);
});

test('deleting an organization WorkOS already deleted (a try that failed half way) finishes the job', async () => {
  const made = (await ana('/v1/orgs', { body: { name: 'Half gone' } })).body;
  await moga(`/v1/admin/plans/${made.id}`, { plan: 'team', seats: 2 });
  await ana(`/v1/orgs/${made.id}/invitations`, { body: { email: 'cy@example.com' } });
  // an earlier try deleted it at WorkOS, memberships and all, and failed before the Hub marked it deleted
  orgs.delete(made.id);
  for (let i = memberships.length - 1; i >= 0; i--) if (memberships[i]!.organization_id === made.id) memberships.splice(i, 1);
  assert.deepEqual((await ana(`/v1/orgs/${made.id}`, { method: 'DELETE' })).body, { id: made.id, deleted: true });
  assert.deepEqual((await ana('/v1/me/orgs')).body.orgs, []);
  assert.equal(invitations.find((i) => i.organization_id === made.id)?.state, 'revoked', 'its open invitations are taken back');
  assert.equal((await ana(`/v1/orgs/${made.id}`)).status, 404);
});

test('the operations: an organization made, a project saved into it and moved out, as the Studio and agents ask', async () => {
  process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  process.env.MOGA_HUB_URL = url;
  delete process.env.MOGA_HUB_TOKEN;
  fs.writeFileSync(path.join(process.env.MOGA_HOME, 'hub.json'), JSON.stringify({ hub: url, token: tokenOf('user_cy'), user: { id: 'user_cy', name: 'Cy' } }));
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);
  const made = await run('hub_org_create', { name: 'Cy & Co' });
  assert.deepEqual(
    (await run('hub_orgs')).orgs.map((o: any) => [o.name, o.role]),
    [['Cy & Co', 'owner']],
  );
  // paid for (as billing will): two Team seats
  await moga(`/v1/admin/plans/${made.id}`, { plan: 'team', seats: 2 });
  await run('cloud_save', { space: made.id });
  const inOrg = await run('cloud_projects', { space: made.id });
  assert.equal(inOrg.projects.length, 1);
  assert.ok(inOrg.used > 0);
  assert.equal((await run('cloud_move', { space: 'user_cy' })).space, 'user_cy');
  assert.equal((await run('cloud_projects', { space: made.id })).used, 0);
  assert.equal((await run('hub_org_invite', { id: made.id, email: 'dee@example.com' })).taken, 2);
});

test('removing a member stops existing copies, even passive copies and rooms waking up without the notice', async (t) => {
  const owner = await person('user_editor', 'Editor', 'editor@example.com');
  const guest = await person('user_guest', 'Guest', 'guest@example.com');
  const other = (await guest('/v1/orgs', { body: { name: 'Independent' } })).body.id as string;
  const org = (await owner('/v1/orgs', { body: { name: 'Collaboration' } })).body.id as string;
  await moga('/v1/admin/plans/' + org, { plan: 'team', seats: 3 });
  await owner('/v1/orgs/' + org + '/invitations', { body: { email: 'guest@example.com' } });
  accept('guest@example.com', 'user_guest');
  assert.ok((await guest('/v1/me/orgs')).body.orgs.some((o: { id: string }) => o.id === org));
  const id = (await owner('/v1/projects', { body: { name: 'Film', space: org } })).body.id as string;
  assert.equal((await save(owner, id, new Uint8Array(8))).status, 201);
  const storage = memoryStore();
  await storage.put({ meta: { id, owner: org, name: 'Film', life: 'live', latest: null, updated: '' } });
  function socket(name: string) {
    let a: unknown = { id: name, who: null, device: null };
    const messages: FromRoom[] = [];
    return {
      messages,
      send: (s: string) => messages.push(JSON.parse(s) as FromRoom),
      closed: 0,
      close(code: number) {
        this.closed = code;
      },
      serializeAttachment: (x: unknown) => {
        a = structuredClone(x);
      },
      deserializeAttachment: () => structuredClone(a),
    };
  }
  const copy = async () => {
    const a = socket('a'),
      b = socket('b');
    const wake = () => new Room({ getWebSockets: () => [a, b], storage } as never, env);
    let room = wake();
    async function say(ws: typeof a, m: ToRoom) {
      await room.webSocketMessage(ws, JSON.stringify(m));
      return ws.messages.at(-1)?.t;
    }
    const join = (ws = b) => say(ws, { t: 'hello', token: tokenOf('user_guest'), keys: true });
    assert.equal(await say(a, { t: 'hello', token: tokenOf('user_editor'), keys: true }), 'state');
    assert.equal(await join(), 'state');
    const change = (ws: typeof a, seq: number) => say(ws, { t: 'change', seq, changes: [{ file: 'compositions/main.json', path: [], value: { seq } }] });
    return {
      a,
      b,
      room,
      join,
      change,
      wake: () => {
        room = wake();
      },
    };
  };
  const unavailable = await copy();
  const spaces = env.SPACES!;
  try {
    env.SPACES = {
      ...spaces,
      get: () => {
        throw new Error('space temporarily unavailable');
      },
    };
    assert.equal(await unavailable.change(unavailable.b, 1), 'error');
    assert.equal(unavailable.b.closed, 1011);
    assert.equal(unavailable.a.messages.at(-1)?.t, 'state');
    assert.ok(unavailable.b.messages.some((m) => m.t === 'error' && m.code === 'retry'));
  } finally {
    env.SPACES = spaces;
  }
  const active = await copy(),
    passive = await copy(),
    missed = await copy(),
    asleep = await copy();
  assert.equal(await active.change(active.b, 1), 'applied');
  // Newer projects must not displace an older room from the removal notice.
  for (let i = 0; i < 33; i++) {
    const created = await owner('/v1/projects', { body: { name: 'Later ' + i, space: org } });
    assert.equal(created.status, 201);
  }
  const rooms = env.ROOMS!;
  t.after(() => {
    env.ROOMS = rooms;
  });
  env.ROOMS = {
    ...rooms,
    get: (key) => ({ fetch: (req) => (new URL(req.url).pathname === '/member-left' && key === id ? active.room.fetch(req) : rooms.get(key).fetch(req)) }),
  };
  assert.equal((await owner('/v1/orgs/' + org + '/members/user_guest', { method: 'DELETE' })).status, 200);
  assert.equal((await guest('/v1/projects/' + id)).status, 404);
  assert.equal(active.b.messages.at(-1)?.t, 'error', 'a saved project receives the notice immediately');
  assert.equal((await guest('/v1/orgs/' + other)).status, 200, 'other memberships remain');
  assert.equal(await active.join(socket('again')), 'error');
  assert.equal(active.b.closed, 4403);
  assert.equal(active.a.closed, 0);
  const before = active.a.messages.length;
  await active.change(active.b, 2);
  assert.equal(active.a.messages.length, before);
  assert.equal(await active.change(active.a, 1), 'applied');
  asleep.wake();
  assert.equal(await asleep.change(asleep.b, 1), 'error');
  // A missed notice gets no grace period.
  assert.equal(await missed.change(missed.b, 1), 'error');
  const got = passive.b.messages.length;
  assert.equal(await passive.change(passive.a, 1), 'applied');
  assert.deepEqual(
    passive.b.messages.slice(got).map((m) => m.t),
    ['error'],
  );

  // A new invitation restores a fresh join. WorkOS may then deactivate the membership independently.
  await owner('/v1/orgs/' + org + '/invitations', { body: { email: 'guest@example.com' } });
  accept('guest@example.com', 'user_guest');
  await guest('/v1/me/orgs');
  const rejoined = await copy();
  const notice = () => rejoined.room.fetch(new Request('https://room/member-left', { method: 'POST', body: JSON.stringify({ org, user: 'user_guest' }) }));
  await notice();
  assert.equal(rejoined.b.closed, 0, 'a late notice cannot end a fresh membership');
  const record = memberships.find((m) => m.user_id === 'user_guest' && m.organization_id === org)!;
  record.status = 'inactive';
  const secret = 'test-events';
  env.WORKOS_WEBHOOK_SECRET = secret;
  t.after(() => {
    delete env.WORKOS_WEBHOOK_SECRET;
  });
  const body = JSON.stringify({ event: 'organization_membership.updated', data: record });
  const at = Date.now();
  const sig = createHmac('sha256', secret)
    .update(at + '.' + body)
    .digest('hex');
  const event = await fetch(url + '/v1/workos/events', { method: 'POST', headers: { 'workos-signature': 't=' + at + ', v1=' + sig }, body });
  assert.equal(event.status, 200);
  assert.equal((await guest('/v1/projects/' + id)).status, 404);
  assert.equal(await rejoined.change(rejoined.b, 1), 'error');
  assert.equal(rejoined.b.closed, 4403);
});
