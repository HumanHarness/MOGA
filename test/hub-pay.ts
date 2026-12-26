// A Hub that takes payments in Waffo Pancake Test Mode, for the tests that pay it: WorkOS and Waffo are stand-ins on this
// computer, and webhook deliveries are signed as Waffo signs them.
import { seedPerson } from '../hub/people.ts';
import { after } from 'node:test';
import assert from 'node:assert/strict';
import type { OrgSubscription } from '../hub/org-pay.ts';
import http from 'node:http';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { orgAsk, planAsk, session } from '../hub/space.ts';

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
  team_monthly_2: 'PROD_fxTeamM2',
  team_yearly_2: 'PROD_fxTeamY2',
  onetime_plus: 'PROD_fxOncePlus',
  onetime_pro: 'PROD_fxOncePro',
  onetime_studio: 'PROD_fxOnceStudio',
  onetime_team: 'PROD_fxOnceTeam',
};

/** What the Hub asked Waffo for, in order. */
export const asked: { path: string; body: Record<string, any> }[] = [];
/** How Waffo's subscriptions stand, by order (active when it says nothing), as its documentation has them: one is
 * canceled once, a second time is refused with its status, and the query answers the status it has now. `down`: Waffo
 * cancels nothing and answers no query, with this status if it is one. `refusal`: why it opens no checkout. */
export const standing = { orders: new Map<string, string>(), down: false as boolean | number, refusal: '' };
/** The email each order was bought with. */
export const buyers = new Map<string, string>();
/** What Waffo lists as paid and as charging, newest first, when the Hub compares (hub/billing-check.ts). */
export const listed: Record<'payments' | 'subscriptionOrders', { id: string; createdAt: string; [field: string]: unknown }[]> = {
  payments: [],
  subscriptionOrders: [],
};
let seq = 0;
const waffo = http.createServer(async (req, res) => {
  let raw = '';
  for await (const c of req) raw += c;
  const u = new URL(req.url!, 'http://x');
  const body = JSON.parse(raw || '{}');
  asked.push({ path: u.pathname, body });
  const send = (data: unknown) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data }));
  const refuse = (status: number, message: string) =>
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ errors: [{ message }] }));
  if (u.pathname.endsWith('/create-session')) {
    if (standing.refusal) return refuse(400, standing.refusal);
    const sid = `cs_${++seq}`;
    return send({ sessionId: sid, checkoutUrl: `https://checkout.waffo.ai/t/${sid}`, expiresAt: '2099-01-01T00:00:00.000Z' });
  }
  if (u.pathname.endsWith('/cancel-order')) {
    const was = standing.orders.get(body.orderId);
    if (standing.down) return refuse(Number(standing.down) > 1 ? Number(standing.down) : 502, 'Failed to cancel subscription');
    if (was && was !== 'active' && was !== 'past_due') return refuse(400, `Subscription cannot be canceled, current status: ${was}`);
    standing.orders.set(body.orderId, 'canceling');
    return send({ orderId: body.orderId, status: 'canceling' });
  }
  if (u.pathname === '/v1/graphql') {
    if (standing.down) return refuse(Number(standing.down) > 1 ? Number(standing.down) : 500, 'Internal server error');
    const list = /^query \{ (payments|subscriptionOrders)\(.*limit: (\d+), offset: (\d+)\)/.exec(body.query);
    if (list) {
      const [from, to] = [/gte: "([^"]+)"/.exec(body.query)?.[1] ?? '', /lte: "([^"]+)"/.exec(body.query)?.[1] ?? '9'];
      const all = listed[list[1] as keyof typeof listed].filter((r) => r.createdAt >= from && r.createdAt <= to);
      return send({ [list[1]!]: all.slice(Number(list[3]), Number(list[3]) + Number(list[2])) });
    }
    if (/buyerEmail/.test(body.query)) return send({ subscriptionOrder: { buyerEmail: buyers.get(body.variables.id) ?? null } });
    const status = standing.orders.get(body.variables.id);
    return send({ subscriptionOrder: status ? { status } : null });
  }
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
/** While set, WorkOS answers no list of invitations. */
export const unreadable = { invitations: false };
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
  if (u.pathname === '/user_management/invitations' && unreadable.invitations) return send({ message: 'down' }, 500);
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
  WAFFO_ORG_CHECKOUT: 'on',
};
export const { server, url } = await serve(env);
after(() => server.close());

export const tokenOf = (id: string) => `mh_${id}.${createHash('sha256').update(id).digest('hex')}`;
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
/** A signed Waffo webhook delivery. A one-time order says it took what its checkout quoted, unless told otherwise. */
export async function deliver(
  eventType: string,
  data: Record<string, unknown>,
  id = `evt_${++ev}`,
  timestamp = new Date(Date.now() + (eventType === 'order.completed' ? 0 : ev * 1000)).toISOString(),
) {
  if (eventType === 'order.completed' && !('chargedAmount' in data)) {
    const quoted = await env.DB.prepare('SELECT price FROM billing_test_checkouts WHERE external_id = ?')
      .bind(data.orderMerchantExternalId ?? '')
      .first<{ price: string | null }>();
    if (quoted?.price) data = { ...data, chargedAmount: quoted.price };
  }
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

/** Runs `during` while D1 refuses to write the checkouts' status, what they sell (`plan`), or the journal of events, so
 * a delivery stops after the space kept it. */
export async function refusing<T>(what: 'status' | 'plan' | 'journal', during: () => Promise<T>): Promise<T> {
  const on = what === 'journal' ? 'INSERT ON billing_test_events' : `UPDATE OF ${what} ON billing_test_checkouts`;
  await env.DB.prepare(`CREATE TRIGGER refuse_checkout BEFORE ${on} BEGIN SELECT RAISE(ABORT, 'interrupted'); END`).run();
  try {
    return await during();
  } finally {
    await env.DB.prepare('DROP TRIGGER refuse_checkout').run();
  }
}

const start = Date.now();
/** An organization with a checkout open, and what its owner, MOGA and Waffo may do to it. */
export async function owner(name: string, pay: 'subscription' | 'prepaid' = 'subscription') {
  const client = await person(`user_${name}`);
  const made = await client('/v1/orgs', { body: { name, pay } });
  assert.equal(made.status, 201);
  const id: string = made.body.id;
  const org = async () => (await orgAsk(env, id, { op: 'org' })).org!;
  return {
    id,
    client,
    org,
    first: made.body.checkout.checkout_id as string,
    checkout: async (body: Record<string, unknown> = { pay: 'subscription' }) => {
      const r = await client(`/v1/orgs/${id}/checkout`, { body });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      return r.body.checkout_id as string;
    },
    /** one delivery: `at` is when it happened, in seconds; `again` makes it another event about the same thing */
    send: async (type: string, order: string, checkout: string, at: number, months: number | null = null, again = '') => {
      const data = { orderId: `${name}_${order}`, orderMerchantExternalId: checkout, ...(months === null ? {} : { currentPeriodEnd: inMonths(months) }) };
      const r = await deliver(type, data, `${name}:${type}:${order}:${checkout}:${at}${again}`, new Date(start + at * 1000).toISOString());
      return r.status === 200 ? (r.body.outcome as string) : r.status;
    },
    status: async (checkout: string) =>
      (await env.DB.prepare('SELECT status FROM billing_test_checkouts WHERE external_id = ?').bind(checkout).first<{ status: string }>())!.status,
    flagged: async () => (await client(`/v1/orgs/${id}`)).body.payment_review === true,
    sub: async (set: Partial<OrgSubscription>) => orgAsk(env, id, { op: 'org', set: { sub: { ...(await org()).sub!, ...set } } }),
    grant: (body: Record<string, unknown> = { plan: 'team', seats: 4 }) =>
      fetch(`${url}/v1/admin/plans/${id}`, { method: 'PUT', headers: { authorization: 'Bearer admin-secret' }, body: JSON.stringify(body) }).then(
        async (r) => ({ status: r.status, body: (await r.json()) as any }),
      ),
  };
}
