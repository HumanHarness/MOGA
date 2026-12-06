// People who run MOGA Hub signed in as themselves (moga_admin in their WorkOS metadata, hub/workos.ts): they read and
// set plans as MOGA's token may, and stay themselves everywhere else. Against the Worker in this process, with a
// stand-in for WorkOS.
import { test, after } from 'node:test';
import http from 'node:http';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { session } from '../hub/space.ts';
import { refreshOrgs } from '../hub/workos.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

/** WorkOS's users' metadata, as its dashboard sets it. */
const metadata: Record<string, Record<string, string>> = { user_ana: { moga_admin: 'true' }, user_bo: {} };
const workos = http.createServer((req, res) => {
  const u = new URL(req.url!, 'http://x');
  const send = (v: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
  const user = /^\/user_management\/users\/(\w+)$/.exec(u.pathname)?.[1];
  if (user && metadata[user]) return send({ id: user, metadata: metadata[user] });
  if (u.pathname === '/user_management/organization_memberships') return send({ data: [] });
  send({ message: 'not found' }, 404);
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
async function person(id: string, name: string) {
  await env.DB.prepare(`INSERT INTO users (id, name, email, created_at, updated_at) VALUES (?, ?, ?, '', '')`).bind(id, name, `${id}@example.com`).run();
  await session(env, id, 'login', createHash('sha256').update(tokenOf(id)).digest('hex'));
  return (p: string, init: { method?: string; body?: unknown; token?: string } = {}) =>
    fetch(`${url}${p}`, {
      method: init.method ?? (init.body ? 'POST' : 'GET'),
      headers: { authorization: `Bearer ${init.token ?? tokenOf(id)}` },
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

test('taking moga_admin away in WorkOS takes the Hub away from them at the next read', async () => {
  metadata.user_bo = { moga_admin: 'true' };
  await refreshOrgs(env, 'user_bo');
  assert.equal((await bo('/v1/admin/plans/user_ana')).status, 200);
  metadata.user_bo = {};
  await refreshOrgs(env, 'user_bo');
  assert.equal((await bo('/v1/admin/plans/user_ana')).status, 403);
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
