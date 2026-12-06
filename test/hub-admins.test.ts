// People who run MOGA Hub signed in as themselves (the org-moga-admin role in MOGA's WorkOS organization, hub/workos.ts):
// they read and set plans as MOGA's token may, and stay themselves everywhere else; WorkOS's webhook changes that at
// once. An action they ask to do as MOGA (x-moga-as: moga, the operations' as) is MOGA's, and the audit trail keeps who
// did it; anyone else asking is refused. Against the Worker in this process, with a stand-in for WorkOS.
import { test, after } from 'node:test';
import http from 'node:http';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { session } from '../hub/space.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

/** WorkOS's memberships, as its dashboard sets them: Ana has moga-admin in MOGA's organization. */
const memberships = [{ id: 'om_1', user_id: 'user_ana', organization_id: 'org_moga', status: 'active', role: { slug: 'org-moga-admin' } }];
const workos = http.createServer((req, res) => {
  const u = new URL(req.url!, 'http://x');
  const send = (v: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
  if (u.pathname === '/user_management/organization_memberships') return send({ data: memberships.filter((m) => m.user_id === u.searchParams.get('user_id')) });
  send({ message: 'not found' }, 404);
});
await new Promise<void>((r) => workos.listen(0, '127.0.0.1', r));
after(() => workos.close());

const env: Env = {
  DB: d1(),
  BLOBS: r2(),
  HUB_ADMIN_TOKEN: 'secret',
  WORKOS_API_KEY: 'sk_test',
  WORKOS_WEBHOOK_SECRET: 'whsec',
  HUB_ADMIN_ORG: 'org_moga',
  WORKOS_API: `http://127.0.0.1:${(workos.address() as { port: number }).port}`,
};
const { server, url } = await serve(env);
after(() => server.close());

const tokenOf = (id: string) => `mh_${id}.${createHash('sha256').update(id).digest('hex')}`;
async function person(id: string, name: string) {
  await env.DB.prepare(`INSERT INTO users (id, name, email, created_at, updated_at) VALUES (?, ?, ?, '', '')`).bind(id, name, `${id}@example.com`).run();
  await session(env, id, 'login', createHash('sha256').update(tokenOf(id)).digest('hex'));
  return (p: string, init: { method?: string; body?: unknown; token?: string; headers?: Record<string, string> } = {}) =>
    fetch(`${url}${p}`, {
      method: init.method ?? (init.body ? 'POST' : 'GET'),
      headers: { authorization: `Bearer ${init.token ?? tokenOf(id)}`, ...init.headers },
      body: init.body ? JSON.stringify(init.body) : undefined,
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
}
const ana = await person('user_ana', 'Ana');
const bo = await person('user_bo', 'Bo');

test('a person who runs the Hub reads and sets anyone’s plan; anyone else is turned away', async () => {
  assert.equal((await ana('/v1/me')).body.staff, true);
  assert.equal((await bo('/v1/me')).body.staff, undefined);
  assert.equal((await bo('/v1/admin/plans/user_ana', { method: 'PUT', body: { plan: 'studio' } })).status, 403);
  assert.equal((await bo('/v1/admin/plans/user_bo')).status, 403);
  const set = await ana('/v1/admin/plans/user_bo', { method: 'PUT', body: { plan: 'pro', until: null } });
  assert.deepEqual([set.body.plan, set.body.quota, set.body.devices], ['pro', 100 * 1024 ** 3, 5]);
  assert.equal((await ana('/v1/admin/plans/user_bo')).body.plan, 'pro');
  assert.equal((await bo('/v1/me')).body.plan.plan, 'pro', 'Bo sees it as his own');
  assert.equal((await ana('/v1/admin/users')).status, 200, 'and sees the people');
});

/** Sends WorkOS's event, signed as WorkOS signs it (or with another secret, or at another time). */
function event(e: { event: string; data: unknown }, o: { secret?: string; at?: number } = {}) {
  const body = JSON.stringify({ id: 'event_1', ...e });
  const t = String(o.at ?? Date.now());
  const v1 = createHmac('sha256', o.secret ?? 'whsec')
    .update(`${t}.${body}`)
    .digest('hex');
  return fetch(`${url}/v1/workos/events`, { method: 'POST', headers: { 'workos-signature': `t=${t}, v1=${v1}` }, body }).then((r) => r.status);
}

test("WorkOS's webhook gives and takes the Hub at once; an unsigned or old event is refused", async () => {
  const m = { id: 'om_2', user_id: 'user_bo', organization_id: 'org_moga', status: 'active', role: { slug: 'org-moga-admin' } };
  memberships.push(m);
  assert.equal(await event({ event: 'organization_membership.created', data: m }, { secret: 'other' }), 401);
  assert.equal(await event({ event: 'organization_membership.created', data: m }, { at: Date.now() - 10 * 60_000 }), 401);
  assert.equal((await bo('/v1/admin/plans/user_ana')).status, 403, 'nothing read yet');
  assert.equal(await event({ event: 'organization_membership.created', data: m }), 200);
  assert.equal((await bo('/v1/admin/plans/user_ana')).status, 200);
  m.role = { slug: 'member' };
  assert.equal(await event({ event: 'organization_membership.updated', data: m }), 200);
  assert.equal((await bo('/v1/admin/plans/user_ana')).status, 403, 'another role');
  assert.equal((await bo('/v1/me')).body.staff, undefined);
});

test('they stay themselves: their own profile, their own space', async () => {
  assert.equal((await ana('/v1/me', { body: { name: 'Ana B' } })).body.name, 'Ana B');
  const made = await ana('/v1/projects', { body: { name: 'mine' } });
  assert.equal(made.status, 201);
  assert.equal((await ana('/v1/me/projects')).body.projects.length, 1);
});

test('hub_me shows a person who runs the Hub, and hub_plan reads and sets a plan as them', async () => {
  process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
  process.env.MOGA_HUB_URL = url;
  delete process.env.MOGA_HUB_TOKEN;
  fs.writeFileSync(
    path.join(process.env.MOGA_HOME, 'hub.json'),
    JSON.stringify({ hub: url, token: tokenOf('user_ana'), user: { id: 'user_ana', name: 'Ana' } }),
  );
  const ctx = createContext(tmpProject());
  const run = (name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);
  assert.equal((await run('hub_me')).user.staff, true);
  assert.equal((await run('hub_plan', { user: 'user_bo', plan: 'studio', until: null })).plan, 'studio');
  assert.equal((await run('hub_plan', { user: 'user_bo' })).devices, 10);
});

/** Signs a person in on this computer (hub.json), as hub_sign_in leaves it. */
function signedInHere(id: string, staff: boolean) {
  fs.writeFileSync(
    path.join(process.env.MOGA_HOME!, 'hub.json'),
    JSON.stringify({ hub: url, token: tokenOf(id), user: { id, name: id, ...(staff ? { staff } : {}) } }),
  );
}
const project = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, project);
function tile(tag: string) {
  const d = path.join(project.project.dir, 'components', tag);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'component.js'), `export default class extends HTMLElement {\n  renderAt() {\n    this.textContent = '${tag}';\n  }\n}\n`);
  fs.writeFileSync(path.join(d, 'schema.json'), JSON.stringify({ title: tag, description: `A tile that says ${tag}`, properties: {} }));
}
const publish = (tag: string, name: string, extra: Record<string, unknown> = {}) =>
  run('hub_publish', { tag, version: '1.0.0', name, preview: false, ...extra });
const ownerOf = async (name: string) =>
  await env.DB.prepare(`SELECT p.owner, v.publisher FROM packages p JOIN versions v ON v.name = p.name WHERE p.name = ?`)
    .bind(name)
    .first<{ owner: string; publisher: string }>();
const trail = async () =>
  (
    await env.DB.prepare(`SELECT actor, as_moga, action, target FROM audit ORDER BY id`).all<{
      actor: string;
      as_moga: number;
      action: string;
      target: string;
    }>()
  ).results.map((r) => `${r.actor}${r.as_moga ? ' as moga' : ''}: ${r.action} ${r.target}`);

test('signed in, a person who runs the Hub acts as MOGA when an action asks, and the audit trail keeps who did it', async () => {
  delete process.env.MOGA_HUB_TOKEN;
  signedInHere('user_ana', true);
  await env.DB.prepare(`DELETE FROM audit`).run();
  for (const t of ['official-tile', 'ana-tile', 'house-tile', 'self-tile']) tile(t);
  // a name under @moga/ is MOGA's: it goes as MOGA unasked
  await publish('official-tile', '@moga/tile');
  assert.deepEqual({ ...(await ownerOf('@moga/tile')) }, { owner: 'moga', publisher: 'moga' });
  // anything else is theirs unless they ask
  await publish('ana-tile', 'ana-tile');
  assert.equal((await ownerOf('ana-tile'))!.owner, 'user_ana');
  await publish('house-tile', 'house-tile', { as: 'moga' });
  assert.equal((await ownerOf('house-tile'))!.owner, 'moga');
  // as themselves they may not take @moga/
  await assert.rejects(publish('self-tile', '@moga/self', { as: 'self' }), /@moga\/ is MOGA's own/);
  await run('hub_yank', { name: '@moga/tile@1.0.0', reason: 'a test' });
  // MOGA's package is not theirs as themselves
  await assert.rejects(run('hub_unlist', { name: 'house-tile' }), /belongs to someone else/);
  await run('hub_unlist', { name: 'house-tile', as: 'moga' });
  // reviewing, trusting and plans go as themselves, even with MOGA's token in the environment
  process.env.MOGA_HUB_TOKEN = 'secret';
  await run('hub_trust', { user: 'user_bo' });
  await run('hub_plan', { user: 'user_bo', plan: 'plus', until: null });
  delete process.env.MOGA_HUB_TOKEN;
  assert.deepEqual(await trail(), [
    'user_ana as moga: publish @moga/tile@1.0.0',
    'user_ana as moga: publish house-tile@1.0.0',
    'user_ana as moga: yank @moga/tile@1.0.0',
    'user_ana as moga: unlist house-tile',
    'user_ana: user user_bo',
    'user_ana: plan user_bo',
  ]);
  const read = await ana('/v1/admin/audit?actor=user_ana&limit=2');
  assert.deepEqual(
    read.body.audit.map((a: { action: string; as: string }) => `${a.action} ${a.as}`),
    ['plan self', 'user self'],
  );
  assert.equal((await bo('/v1/admin/audit')).status, 403);
});

test("anyone else asking to act as MOGA is refused; MOGA's admin token works as before", async () => {
  const asMoga = { 'x-moga-as': 'moga' };
  const refused = await bo('/v1/me', { headers: asMoga });
  assert.equal(refused.status, 403);
  assert.match(refused.body.error, /only a person who runs the Hub/);
  assert.equal((await bo('/v1/admin/plans/user_bo', { method: 'PUT', body: { plan: 'studio' }, headers: asMoga })).status, 403);
  assert.equal((await fetch(`${url}/v1/me`, { headers: asMoga })).status, 401, 'nobody signed in');
  assert.equal((await ana('/v1/me', { headers: { 'x-moga-as': 'someone' } })).status, 400);
  assert.equal((await ana('/v1/me')).body.id, 'user_ana', 'without it, themselves');
  signedInHere('user_bo', false);
  tile('bo-tile');
  await assert.rejects(publish('bo-tile', 'bo-moga', { as: 'moga' }), /only a person who runs the Hub/);
  // the break-glass token, with nobody signed in here
  fs.rmSync(path.join(process.env.MOGA_HOME!, 'hub.json'));
  process.env.MOGA_HUB_TOKEN = 'secret';
  try {
    await env.DB.prepare(`DELETE FROM audit`).run();
    await publish('bo-tile', '@moga/token-tile');
    assert.equal((await ownerOf('@moga/token-tile'))!.owner, 'moga');
    assert.equal((await run('hub_me')).as, 'moga');
    assert.deepEqual(await trail(), ['moga as moga: publish @moga/token-tile@1.0.0']);
  } finally {
    delete process.env.MOGA_HUB_TOKEN;
  }
});

test('a review is decided by the person who runs the Hub, by name', async () => {
  signedInHere('user_ana', true);
  await env.DB.prepare(`DELETE FROM audit`).run();
  await run('hub_request_public', { name: 'ana-tile' });
  await run('hub_review', { approve: ['ana-tile'] });
  const r = await env.DB.prepare(`SELECT decided_by FROM review_requests WHERE name = 'ana-tile'`).first<{ decided_by: string }>();
  assert.equal(r!.decided_by, 'user_ana');
  assert.deepEqual(await trail(), ['user_ana: review ana-tile']);
});
