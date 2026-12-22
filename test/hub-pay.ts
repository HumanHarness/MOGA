// A Hub that takes payments in Waffo Pancake Test Mode, for the tests that pay it: WorkOS and Waffo are stand-ins on this
// computer, and webhook deliveries are signed as Waffo signs them.
import { seedPerson } from '../hub/people.ts';
import { after } from 'node:test';
import http from 'node:http';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { planAsk, session } from '../hub/space.ts';

export const GB = 1024 ** 3;
const rsa = () =>
  generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
const merchantKeys = rsa();
const webhookKeys = rsa();
const STORE = 'STO_fixtureStore02';
export const PRODUCTS = {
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
export const asked: { path: string; body: Record<string, any> }[] = [];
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
export const orgs = new Set<string>();
const memberships: { id: string; user_id: string; organization_id: string; status: string }[] = [];
export const invitations: { id: string; email: string; organization_id: string; state: string }[] = [];
let n = 0;
/** Run while WorkOS makes an invitation. */
export const inviting: { before?: () => Promise<void> } = {};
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
    await inviting.before?.();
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

export const env: Env = {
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
};
export const { server, url } = await serve(env);
after(() => server.close());

const tokenOf = (id: string) => `mh_${id}.${createHash('sha256').update(id).digest('hex')}`;
export async function person(id: string) {
  await seedPerson(env, id, id, `${id}@example.com`);
  await session(env, id, 'login', createHash('sha256').update(tokenOf(id)).digest('hex'));
  await planAsk(env, id, { trial: '2020-01-01T00:00:00.000Z' });
  return (p: string, init: { method?: string; body?: unknown } = {}) =>
    fetch(`${url}${p}`, {
      method: init.method ?? (init.body ? 'POST' : 'GET'),
      headers: { authorization: `Bearer ${tokenOf(id)}` },
      body: init.body ? JSON.stringify(init.body) : undefined,
    }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
}

let ev = 0;
/** A signed Waffo webhook delivery. */
export function deliver(
  eventType: string,
  data: Record<string, unknown>,
  id = `evt_${++ev}`,
  timestamp = new Date(Date.now() + (eventType === 'order.completed' ? 0 : ev * 1000)).toISOString(),
) {
  const raw = JSON.stringify({
    id,
    eventId: id,
    eventType,
    timestamp,
    storeId: STORE,
    mode: 'test',
    data: { currency: 'USD', ...data },
  });
  const t = String(Date.now());
  const v1 = sign('sha256', Buffer.from(`${t}.${raw}`), webhookKeys.privateKey).toString('base64');
  return fetch(`${url}/v1/webhooks/waffo/test`, {
    method: 'POST',
    headers: { 'x-waffo-signature': `t=${t},v1=${v1}`, 'x-waffo-event': eventType },
    body: raw,
  }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));
}
export const lastSession = () => asked.filter((a) => a.path.endsWith('/create-session')).at(-1)!.body;
export const inMonths = (m: number) => new Date(Date.now() + m * 30 * 86_400_000).toISOString().slice(0, 10);
