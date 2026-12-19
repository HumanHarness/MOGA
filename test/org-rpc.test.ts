// hub_orgs, hub_org_create, hub_org_rename, hub_org_invite, hub_org_revoke, hub_org_role, hub_org_remove, hub_org_leave and
// hub_org_delete over HTTP and the Studio's Hono client, the calls Settings › 组织 and the team flow make: organizations
// are the account's whichever project the URL names, refusals keep their messages, and input the schema does not take
// is refused before anything is sent. Against the Hub in this process, with WorkOS stood in for.
import { seedPerson, seedSession } from '../hub/people.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, r2, serve } from '../hub/local.ts';
import type { Env } from '../hub/worker.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { saveSession } from '../ops/hub-session.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
delete process.env.MOGA_HUB_TOKEN;

/** WorkOS's organizations, memberships and invitations, in memory. */
const orgs = new Map<string, { id: string; name: string }>();
const memberships: { id: string; user_id: string; organization_id: string; status: string }[] = [];
const invitations: { id: string; email: string; organization_id: string; state: string }[] = [];
let n = 0;
const workos = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const b = JSON.parse(body || '{}');
  const u = new URL(req.url!, 'http://x');
  const send = (v: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
  if (req.headers.authorization !== 'Bearer sk_test') return send({ message: 'unauthorized' }, 401);
  if (u.pathname === '/organizations' && req.method === 'POST') {
    const o = { id: `org_${++n}`, name: b.name };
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
    const m = { id: `om_${++n}`, user_id: b.user_id, organization_id: b.organization_id, status: 'active' };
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
    const i = { id: `inv_${++n}`, email: b.email, organization_id: b.organization_id, state: 'pending' };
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
const hub = await serve(env);
process.env.MOGA_HUB_URL = hub.url;
after(() => hub.server.close());
const token = (id: string, d: string) => `mh_${id}.${d.repeat(64)}`;
const ANA = token('user_ana', '0');
const BO = token('user_bo', '1');
await seedPerson(env, 'user_ana', 'Ana', 'ana@example.com');
await seedSession(env, 'user_ana', ANA);
await seedPerson(env, 'user_bo', 'Bo', 'bo@example.com');
await seedSession(env, 'user_bo', BO);
/** MOGA puts the organization on Team with its seats, as a payment does. */
const payFor = (org: string, seats: number) =>
  fetch(`${hub.url}/v1/admin/plans/${org}`, { method: 'PUT', headers: { authorization: 'Bearer secret' }, body: JSON.stringify({ plan: 'team', seats }) });
/** Bo accepts the invitation WorkOS emailed. */
function accept(email: string, user: string) {
  const i = invitations.find((x) => x.email === email && x.state === 'pending')!;
  i.state = 'accepted';
  memberships.push({ id: `om_${++n}`, user_id: user, organization_id: i.organization_id, status: 'active' });
}

test('Settings and the team flow make, fill and end an organization through HTTP and Hono', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(tmpProject());
  const other = createContext(tmpProject());
  const e = (await registry.run('open_project', { dir: other.project.dir }, ctx)) as { id: string };
  const srv = await listen(
    withProjects(createHandler(ctx.project, { registry, ctx }), (id) => {
      assert.equal(id, e.id);
      return createHandler(other.project, { registry, ctx: other });
    }),
  );
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const scoped = `${base}/p/${e.id}`;
  const plain = (at: string, op: string, body?: object) => fetch(`${at}/api/ops/${op}`, { method: 'POST', body: JSON.stringify(body) });
  const refused = async (r: Promise<{ json(): Promise<unknown> }>) => {
    const b = (await (await r).json()) as { ok: boolean; error?: string };
    assert.equal(b.ok, false);
    return b.error as string;
  };
  try {
    // signed out: organizations need an account
    assert.equal(await refused(requestOperation(base, 'hub_orgs', {})), 'organizations need an account: sign in first (hub_sign_in)');
    process.env.MOGA_HUB_TOKEN = ANA;

    // made unpaid: no plan, no invitations until its seats are paid for
    const made = await (await requestOperation(base, 'hub_org_create', { name: 'Studio A' })).json();
    assert.ok(made.ok);
    const org = made.result.id;
    assert.deepEqual([made.result.state, made.result.plan, made.result.owner], ['pending', null, 'user_ana']);
    assert.equal(
      await refused(requestOperation(scoped, 'hub_org_invite', { id: org, email: 'bo@example.com' })),
      'pay for its seats first: an organization opens once paid',
    );
    await payFor(org, 3);
    const listed = await (await plain(scoped, 'hub_orgs', {})).json();
    assert.deepEqual(
      listed.result.orgs.map((o: { name: string; role: string; plan: string; state: string }) => [o.name, o.role, o.plan, o.state]),
      [['Studio A', 'owner', 'team', 'active']],
    );
    const renamed = await (await requestOperation(scoped, 'hub_org_rename', { id: org, name: 'Studio Ana' })).json();
    assert.equal(renamed.ok && renamed.result.name, 'Studio Ana');

    // an invitation taken back, then one accepted: Bo is made admin, then a member again
    const invited = await (await requestOperation(base, 'hub_org_invite', { id: org, email: 'bo@example.com' })).json();
    assert.ok(invited.ok);
    assert.deepEqual(
      invited.result.invitations.map((i) => i.email),
      ['bo@example.com'],
    );
    const revoked = await (await requestOperation(base, 'hub_org_revoke', { id: org, invitation: invited.result.invitations[0]!.id })).json();
    assert.deepEqual(revoked.ok && revoked.result.invitations, []);
    await requestOperation(base, 'hub_org_invite', { id: org, email: 'bo@example.com' });
    accept('bo@example.com', 'user_bo');
    // Bo's own list is where the Hub learns they accepted
    process.env.MOGA_HUB_TOKEN = BO;
    const his = await (await requestOperation(base, 'hub_orgs', {})).json();
    assert.deepEqual(his.ok && his.result.orgs.map((o) => [o.name, o.role]), [['Studio Ana', 'member']]);
    process.env.MOGA_HUB_TOKEN = ANA;
    const admin = await (await requestOperation(scoped, 'hub_org_role', { id: org, user: 'user_bo', role: 'admin' })).json();
    assert.ok(admin.ok);
    assert.deepEqual(
      admin.result.members.map((m) => [m.id, m.role]),
      [
        ['user_ana', 'owner'],
        ['user_bo', 'admin'],
      ],
    );
    const removed = await (await requestOperation(base, 'hub_org_remove', { id: org, user: 'user_bo' })).json();
    assert.ok(removed.ok && 'members' in removed.result && removed.result.members.length === 1);

    // Bo, invited again, leaves on their own; signed out, leaving is refused
    await requestOperation(base, 'hub_org_invite', { id: org, email: 'bo@example.com' });
    accept('bo@example.com', 'user_bo');
    process.env.MOGA_HUB_TOKEN = BO;
    await requestOperation(base, 'hub_orgs', {});
    // leaving asks the Hub who is signed in on this computer: Bo's own session
    delete process.env.MOGA_HUB_TOKEN;
    saveSession({ hub: hub.url, token: BO, user: { id: 'user_bo', name: 'Bo' } });
    const left = await (await requestOperation(scoped, 'hub_org_leave', { id: org })).json();
    assert.deepEqual(left, { ok: true, result: { left: org } });
    saveSession(null);
    assert.equal(await refused(requestOperation(scoped, 'hub_org_leave', { id: org })), 'sign in first (hub_sign_in)');
    process.env.MOGA_HUB_TOKEN = ANA;

    const deleted = await (await requestOperation(base, 'hub_org_delete', { id: org })).json();
    assert.deepEqual(deleted, { ok: true, result: { id: org, deleted: true } });
    const none = await (await requestOperation(base, 'hub_orgs', {})).json();
    assert.deepEqual(none.ok && none.result.orgs, []);

    // input the schema does not take
    assert.match(await refused(plain(base, 'hub_org_create', {})), /name/);
    assert.match(await refused(plain(base, 'hub_org_create', { name: 'X', months: 2 })), /months/);
    assert.match(await refused(plain(base, 'hub_org_role', { id: org, user: 'user_bo', role: 'boss' })), /role/);
    assert.match(await refused(plain(base, 'hub_org_invite', { id: org })), /email/);
    assert.match(await refused(plain(base, 'hub_org_revoke', { id: org })), /invitation/);
  } finally {
    delete process.env.MOGA_HUB_TOKEN;
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
