// hub_checkout, hub_test_checkout, hub_cancel_plan, hub_billing_portal, hub_test_portal, hub_org, hub_org_checkout and
// hub_org_cancel over HTTP and the Studio's Hono client, the calls Settings › 方案与账单 and the Team dialog make: paying
// is the account's whichever project the URL names, refusals keep their messages, and input the schema does not take
// is refused before anything is sent. Against the Hub in this process, with Waffo (Test Mode) and WorkOS stood in for.
import { seedPerson } from '../hub/people.ts';
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, generateKeyPairSync } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { planAsk, session } from '../hub/space.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
delete process.env.MOGA_HUB_TOKEN;

const rsa = () =>
  generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const merchantKeys = rsa();
const webhookKeys = rsa();
const STORE = 'STO_fixtureStore02';
const PRODUCTS = {
  plus_monthly: 'PROD_fxPlusM',
  plus_yearly: 'PROD_fxPlusY',
  pro_monthly: 'PROD_fxProM',
  pro_yearly: 'PROD_fxProY',
  studio_monthly: 'PROD_fxStudioM',
  studio_yearly: 'PROD_fxStudioY',
  team_monthly: 'PROD_fxTeamM',
  team_yearly: 'PROD_fxTeamY',
  onetime_plus: 'PROD_fxOncePlus',
  onetime_pro: 'PROD_fxOncePro',
  onetime_studio: 'PROD_fxOnceStudio',
  onetime_team: 'PROD_fxOnceTeam',
};

/** What the Hub asked Waffo for, in order. */
const asked: { path: string; body: Record<string, any> }[] = [];
let seq = 0;
const waffo = http.createServer(async (req, res) => {
  let raw = '';
  for await (const c of req) raw += c;
  const u = new URL(req.url!, 'http://x');
  const body = JSON.parse(raw || '{}');
  asked.push({ path: u.pathname, body });
  const send = (data: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data }));
  if (u.pathname.endsWith('/create-session')) {
    const sid = `cs_${++seq}`;
    return send({ sessionId: sid, checkoutUrl: `https://checkout.waffo.ai/t/${sid}`, expiresAt: '2099-01-01T00:00:00.000Z' });
  }
  if (u.pathname.endsWith('/cancel-order')) return send({ orderId: body.orderId, status: 'canceling' });
  if (u.pathname.endsWith('/issue-session-token')) return send({ token: 'tok_1', portalUrl: 'https://portal.waffo.ai/s' });
  res.writeHead(404).end('{}');
});
await new Promise<void>((r) => waffo.listen(0, '127.0.0.1', r));
after(() => waffo.close());

/** WorkOS's organizations and memberships, in memory. */
const orgs = new Set<string>();
const memberships: { id: string; user_id: string; organization_id: string; status: string }[] = [];
const invitations: { id: string; email: string; organization_id: string; state: string }[] = [];
let n = 0;
const workos = http.createServer(async (req, res) => {
  let raw = '';
  for await (const c of req) raw += c;
  const b = JSON.parse(raw || '{}');
  const u = new URL(req.url!, 'http://x');
  const send = (v: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
  if (u.pathname === '/organizations' && req.method === 'POST') {
    const id = `org_${++n}`;
    orgs.add(id);
    return send({ id, name: b.name }, 201);
  }
  const org = /^\/organizations\/(org_\w+)$/.exec(u.pathname);
  if (org && req.method === 'DELETE') return orgs.delete(org[1]!) ? res.writeHead(202).end('Accepted') : send({ message: 'not found' }, 404);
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
    if (at < 0) return send({ message: 'not found' }, 404);
    memberships.splice(at, 1);
    return res.writeHead(202).end('Accepted');
  }
  if (u.pathname === '/user_management/invitations' && req.method === 'POST') {
    const i = { id: `inv_${++n}`, email: b.email, organization_id: b.organization_id, state: 'pending' };
    invitations.push(i);
    return send(i, 201);
  }
  if (u.pathname === '/user_management/invitations')
    return send({ data: invitations.filter((i) => i.organization_id === u.searchParams.get('organization_id')) });
  const revoke = /^\/user_management\/invitations\/(inv_\w+)\/revoke$/.exec(u.pathname);
  if (revoke)
    return send(
      Object.assign(
        invitations.find((i) => i.id === revoke[1])!,
        { state: 'revoked' },
      ),
    );
  send({ message: 'no route' }, 404);
});
await new Promise<void>((r) => workos.listen(0, '127.0.0.1', r));
after(() => workos.close());

const env: Env = {
  DB: d1(),
  BLOBS: r2(),
  HUB_ADMIN_TOKEN: 'admin-secret',
  WORKOS_API_KEY: 'sk_test',
  WORKOS_API: `http://127.0.0.1:${(workos.address() as { port: number }).port}`,
  WAFFO_TEST_MODE: '1',
  WAFFO_TEST_API: `http://127.0.0.1:${(waffo.address() as { port: number }).port}`,
  WAFFO_TEST_MERCHANT_ID: 'MER_fixtureMerchant02',
  WAFFO_TEST_PRIVATE_KEY: merchantKeys.privateKey,
  WAFFO_TEST_STORE_ID: STORE,
  WAFFO_TEST_WEBHOOK_PUBLIC_KEY: webhookKeys.publicKey,
  WAFFO_TEST_PRODUCTS: JSON.stringify(PRODUCTS),
  WAFFO_ORG_CHECKOUT: 'on',
};
const hub = await serve(env);
process.env.MOGA_HUB_URL = hub.url;
after(() => hub.server.close());
const ANA = `mh_user_ana.${createHash('sha256').update('user_ana').digest('hex')}`;
await seedPerson(env, 'user_ana', 'Ana', 'ana@example.com');
await session(env, 'user_ana', 'login', createHash('sha256').update(ANA).digest('hex'));
// past the trial, so a plan is bought
await planAsk(env, 'user_ana', { trial: '2020-01-01T00:00:00.000Z' });

test('Settings and the Team dialog start checkouts, cancel and open portals through HTTP and Hono', async () => {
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
    // signed out: a checkout needs an account
    assert.equal(
      await refused(requestOperation(base, 'hub_test_checkout', { plan: 'plus', interval: 'monthly' })),
      'checkout needs an account: sign in first (hub_sign_in)',
    );
    process.env.MOGA_HUB_TOKEN = ANA;

    // one's own plan: a Test Mode checkout through either project, and the portal
    const started = await (
      await requestOperation(scoped, 'hub_test_checkout', { plan: 'plus', interval: 'monthly', dark_mode: true, language: 'zh-Hans' })
    ).json();
    assert.ok(started.ok);
    assert.deepEqual([started.result.mode, started.result.kind, started.result.plan, started.result.amount], ['test', 'subscription', 'plus', 6]);
    assert.match(started.result.checkout_url, /^https:\/\/checkout\.waffo\.ai\//);
    // the checkout page's look goes on to Waffo
    const session = asked.findLast((a) => a.path.endsWith('/create-session'))!.body;
    assert.deepEqual([session.darkMode, typeof session.language], [true, 'string']);
    const once = await (await plain(base, 'hub_test_checkout', { plan: 'pro', months: 3 })).json();
    assert.deepEqual([once.result.kind, once.result.interval, once.result.months], ['prepaid', null, 3]);
    const portal = await (await requestOperation(scoped, 'hub_test_portal', {})).json();
    assert.ok(portal.ok && portal.result.portal_url.startsWith('https://portal.waffo.ai/'));
    // live payments are not set up on this hub: each live call says so
    assert.equal(await refused(requestOperation(base, 'hub_checkout', { plan: 'pro', interval: 'yearly' })), 'payments are not set up on this hub');
    assert.equal(await refused(requestOperation(base, 'hub_cancel_plan', {})), 'payments are not set up on this hub');
    assert.equal(await refused(plain(scoped, 'hub_billing_portal', {})), 'payments are not set up on this hub');

    // an organization: read, paid for by subscription or a prepaid period; nothing renews yet to cancel
    const made = await (await requestOperation(base, 'hub_org_create', { name: 'Studio A' })).json();
    assert.ok(made.ok);
    const org = made.result.id;
    const read = await (await requestOperation(scoped, 'hub_org', { id: org })).json();
    assert.deepEqual(read.ok && [read.result.state, read.result.billing, read.result.taken], ['pending', null, 1]);
    const sub = await (await requestOperation(base, 'hub_org_checkout', { id: org, pay: 'subscription', interval: 'monthly', seats: 2 })).json();
    assert.ok(sub.ok);
    assert.deepEqual([sub.result.kind, sub.result.plan, sub.result.org, sub.result.seats, sub.result.amount], ['subscription', 'team', org, 2, 24]);
    const prepaid = await (await plain(scoped, 'hub_org_checkout', { id: org, pay: 'prepaid', months: 3, seats: 2 })).json();
    assert.deepEqual([prepaid.result.kind, prepaid.result.months, prepaid.result.amount], ['prepaid', 3, 72]);
    assert.equal(await refused(requestOperation(base, 'hub_org_cancel', { id: org })), 'it has no renewing subscription to cancel');

    // input the schema does not take
    assert.match(await refused(plain(base, 'hub_test_checkout', { plan: 'team', interval: 'monthly' })), /plan/);
    assert.match(await refused(plain(base, 'hub_test_checkout', { plan: 'plus', months: 2 })), /months/);
    assert.match(await refused(plain(base, 'hub_checkout', { plan: 'plus' })), /interval/);
    assert.match(await refused(plain(base, 'hub_org_checkout', { pay: 'prepaid' })), /id/);
    assert.match(await refused(plain(base, 'hub_org', {})), /id/);
  } finally {
    delete process.env.MOGA_HUB_TOKEN;
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
