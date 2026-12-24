// What every part of MOGA Hub shares (worker.ts: packages and accounts; projects.ts: whole projects): the bindings it
// runs with, how it answers, and who is asking.

import type { Builder } from '../ops/component-build.ts';

export type Row = Record<string, unknown>;
type Stmt = {
  bind(...v: unknown[]): Stmt;
  first<T = Row>(): Promise<T | null>;
  all<T = Row>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
};
export type D1 = { prepare(sql: string): Stmt; batch(s: Stmt[]): Promise<unknown> };
type Obj = {
  arrayBuffer(): Promise<ArrayBuffer>;
  body?: ReadableStream<Uint8Array>;
  size?: number;
  httpMetadata?: { contentType?: string };
  /** at-rest.ts keeps how an object was sealed here */
  customMetadata?: Record<string, string>;
};
export type R2 = {
  /** with range, only those bytes (R2's own ranged read); size is the whole object's */
  get(key: string, o?: { range?: { offset: number; length?: number } }): Promise<Obj | null>;
  head?(key: string): Promise<{ size: number } | null>;
  put(key: string, value: Uint8Array, o?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }): Promise<unknown>;
  delete(keys: string | string[]): Promise<unknown>;
};
/** Workers Analytics Engine: one data point per request (usage.ts) */
export type Usage = { writeDataPoint(p: { blobs: string[]; doubles: number[]; indexes: string[] }): void };
type Limiter = { limit(o: { key: string }): Promise<{ success: boolean }> };
export type Env = {
  DB: D1;
  BLOBS: R2;
  RATE?: Limiter;
  /** each request counted by surface (usage.ts), in Workers Analytics Engine */
  USAGE?: Usage;
  /** reads of content-addressed bytes (a chunk, a package blob), limited apart: opening one project fetches a chunk
   * per file, more than RATE allows a minute */
  READS?: Limiter;
  /** MOGA's own key, the break-glass entry: publishes as "moga" and may act on any package. Day to day a person who runs
   * the Hub signs in and acts as MOGA per request (x-moga-as: moga, who.ts); this one is kept for when that cannot. */
  HUB_ADMIN_TOKEN?: string;
  /** the key the Hub encrypts what R2 and its rooms keep with (at-rest.ts); without it they keep it as sent */
  HUB_DATA_KEY?: string;
  /** the keys before HUB_DATA_KEY (comma-separated), still opened with while what they sealed is sealed again */
  HUB_DATA_KEY_OLD?: string;
  /** the id of the key HUB_DATA_KEY must be (at-rest.ts keyId): a plain var, so a deploy without that key fails loudly */
  HUB_DATA_KEY_ID?: string;
  /** MOGA's offline archive key, its public half (raw X25519, base64): each new HUB_DATA_KEY is archived to it (keyring.ts) */
  HUB_KEY_ARCHIVE_PUBLIC?: string;
  /** seals and signs what the Hub's OAuth for MCP clients keeps nowhere (oauth.ts): client ids, states, codes */
  MCP_OAUTH_SECRET?: string;
  /** the token ChatGPT's app directory asks to find at /.well-known/openai-apps-challenge (oauth.ts) */
  OPENAI_APPS_CHALLENGE?: string;
  /** WorkOS's API key: organizations, their members and invitations (orgs.ts); without it there are none */
  WORKOS_API_KEY?: string;
  /** the WorkOS organization whose org-moga-admin role runs the Hub (workos.ts) */
  HUB_ADMIN_ORG?: string;
  /** the signing secret of the Hub's WorkOS webhook (POST /v1/workos/events) */
  WORKOS_WEBHOOK_SECRET?: string;
  /** the WorkOS client (AuthKit) people sign in with */
  WORKOS_CLIENT_ID?: string;
  /** WorkOS's API (tests point it at a stand-in) */
  WORKOS_API?: string;
  /** esbuild, for live previews: esbuild-wasm on the edge (edge.ts), the npm package on this computer (local.ts) */
  BUILD?: Builder;
  /** how many bytes a person may keep in the cloud unless MOGA set their own in their space (people.ts ownQuota; default 5 GB) */
  HUB_QUOTA?: string;
  /** live sync's rooms, one Durable Object per synced project (room.ts) */
  ROOMS?: {
    idFromName(name: string): unknown;
    /** a room's id as a public link names it (shares.ts); throws on an id that is not one of this namespace's */
    idFromString?(id: string): unknown;
    get(id: unknown): { fetch(req: Request): Promise<Response> };
  };
  /** the spaces whose storage the Hub counts, one Durable Object per person (later per organization) (space.ts) */
  SPACES?: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } };
  /** the chunk ledger: how many spaces hold each chunk, a shard per hash prefix (ledger.ts) */
  LEDGERS?: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } };
  /** each package's tally of downloads and module loads, written to D1 once a minute (tally.ts) */
  TALLIES?: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } };
  /** Waffo Pancake Test Mode billing (billing.ts): enabled only when WAFFO_TEST_MODE is "1" or "true". */
  WAFFO_TEST_MODE?: string;
  /** Waffo Pancake API base URL (default https://api.waffo.ai; tests point it at a stand-in). */
  WAFFO_TEST_API?: string;
  /** Waffo Test Mode merchant id (MER_…). */
  WAFFO_TEST_MERCHANT_ID?: string;
  /** Waffo Test Mode API Key private key PEM (RSA-SHA256). */
  WAFFO_TEST_PRIVATE_KEY?: string;
  /** Waffo Test Mode store id (STO_…) that owns the six test subscription products. */
  WAFFO_TEST_STORE_ID?: string;
  /** Waffo Test Mode webhook verification public key PEM (RSA-SHA256). */
  WAFFO_TEST_WEBHOOK_PUBLIC_KEY?: string;
  /** JSON object mapping plus_monthly, plus_yearly, pro_monthly, pro_yearly, studio_monthly, studio_yearly to PROD_… ids. */
  WAFFO_TEST_PRODUCTS?: string;
  WAFFO_TEST_PRODUCT_PLUS_MONTHLY?: string;
  WAFFO_TEST_PRODUCT_PLUS_YEARLY?: string;
  WAFFO_TEST_PRODUCT_PRO_MONTHLY?: string;
  WAFFO_TEST_PRODUCT_PRO_YEARLY?: string;
  WAFFO_TEST_PRODUCT_STUDIO_MONTHLY?: string;
  WAFFO_TEST_PRODUCT_STUDIO_YEARLY?: string;
  /** the Team seat products (per seat, the price snapshot multiplies it by the seats): organizations (org-life.ts) */
  WAFFO_TEST_PRODUCT_TEAM_MONTHLY?: string;
  WAFFO_TEST_PRODUCT_TEAM_YEARLY?: string;
  /** the same again: a change of seats moves the order to the product it does not have (billing-pay.ts otherTeam) */
  WAFFO_TEST_PRODUCT_TEAM_MONTHLY_2?: string;
  WAFFO_TEST_PRODUCT_TEAM_YEARLY_2?: string;
  /** one-time products for prepaid periods (priced per month; Team per seat): the way to pay with WeChat Pay */
  WAFFO_TEST_PRODUCT_ONETIME_PLUS?: string;
  WAFFO_TEST_PRODUCT_ONETIME_PRO?: string;
  WAFFO_TEST_PRODUCT_ONETIME_STUDIO?: string;
  WAFFO_TEST_PRODUCT_ONETIME_TEAM?: string;
  /** an organization's checkouts open only when "on" (or "1", "true"): new ones, its next period and its seats. Webhooks,
   * cancelling and the portal work whatever it says, so what was sold keeps working once it is off */
  WAFFO_ORG_CHECKOUT?: string;
  /** Optional comma-separated list of Hub user ids permitted to use Test Mode billing. */
  WAFFO_TEST_ALLOW_USERS?: string;
  /** the public key trymoga.app signs invite passes with (base64url, raw Ed25519; GET /api/beta/key): who is a
   * Marketplace creator (creators.ts). Unset: asked of BETA_URL once per isolate. */
  BETA_PUBLIC_KEY?: string;
  /** where the invite codes live (default https://trymoga.app) */
  BETA_URL?: string;
  /** Waffo Pancake live personal billing (billing-live.ts, docs/decisions/hub.md#billing-live): off until its config is
   * complete. Which Waffo environment it points at: prod (default), or test on UAT, rehearsing the live flow against
   * Waffo Test Mode with test keys. */
  WAFFO_LIVE_ENV?: string;
  /** Waffo Pancake API base URL (default https://api.waffo.ai; tests point it at a stand-in). */
  WAFFO_LIVE_API?: string;
  /** merchant id (MER_…) */
  WAFFO_LIVE_MERCHANT_ID?: string;
  /** API Key private key PEM (RSA-SHA256), a Worker secret */
  WAFFO_LIVE_PRIVATE_KEY?: string;
  /** store id (STO_…) that owns the six subscription products */
  WAFFO_LIVE_STORE_ID?: string;
  /** webhook verification public key PEM (Waffo's, for WAFFO_LIVE_ENV) */
  WAFFO_LIVE_WEBHOOK_PUBLIC_KEY?: string;
  /** JSON object mapping plus_monthly … studio_yearly to PROD_… ids */
  WAFFO_LIVE_PRODUCTS?: string;
  /** new checkouts open only when "on" (or "1", "true"): the switch that opens sales; webhooks, cancelling and the
   * portal work whatever it says, so what was sold keeps working once it is off */
  WAFFO_LIVE_CHECKOUT?: string;
  /** optional comma-separated Hub user ids that alone may open a checkout (a whitelist before sales open to all) */
  WAFFO_LIVE_ALLOW_USERS?: string;
  /** sends MOGA's own email (Cloudflare Email Service, wrangler.jsonc send_email); none on a local Hub */
  MAIL?: { send(m: { to: string; from: { email: string; name: string }; subject: string; text: string }): Promise<unknown> };
  /** who hears of a payment whose amount is off (billing-amount.ts): a destination address verified in Cloudflare Email
   * Routing, a Worker secret; unset: the event is only recorded and logged */
  STAFF_EMAIL?: string;
  /** Dodo Payments personal subscriptions (billing-dodo.ts, docs/decisions/hub.md#billing-dodo): off until its config
   * is complete. Only test_mode (the default) is accepted for now; live_mode is no config. */
  DODO_PAYMENTS_ENVIRONMENT?: string;
  /** Dodo secret API key, a Worker secret */
  DODO_PAYMENTS_API_KEY?: string;
  /** Dodo webhook signing secret (whsec_…), a Worker secret */
  DODO_PAYMENTS_WEBHOOK_KEY?: string;
  /** the Dodo business (bus_…) that owns the products; its webhooks alone are taken */
  DODO_BUSINESS_ID?: string;
  /** JSON object mapping plus_monthly … studio_yearly to pdt_… ids */
  DODO_PRODUCTS?: string;
  /** Dodo API base URL (default https://test.dodopayments.com; tests point it at a stand-in) */
  DODO_API?: string;
  /** new checkouts go to Dodo only when "on" (or "1", "true"); its webhook, cancelling and portal work whatever it says */
  DODO_CHECKOUT?: string;
  /** optional comma-separated Hub user ids whose checkouts alone go to Dodo */
  DODO_ALLOW_USERS?: string;
  /** Deployment environment marker ('uat' on moga-hub-uat; unset in production). */
  MOGA_ENV?: string;
  /** Commit SHA deployed to this Worker (set by UAT deploy workflow). */
  MOGA_DEPLOY_SHA?: string;
};
export type Ctx = { waitUntil(p: Promise<unknown>): void };

export const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers':
    'authorization, content-type, x-moga-as, x-moga-project, x-moga-space, x-moga-visibility, x-moga-request, range, if-range, x-moga-placeholders, x-moga-placeholder, mcp-protocol-version, mcp-session-id, x-moga-surface',
  'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'access-control-expose-headers': 'content-length, content-range, accept-ranges, etag, retry-after, www-authenticate',
};
export const json = (v: unknown, status = 200, cache = 'public, max-age=30') =>
  new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache, ...cors } });
export const fail = (status: number, error: string) => json({ error }, status, 'no-store');
export const now = () => new Date().toISOString();
/** An email address as the Hub compares them: an invitation's, a profile's, a member's, whoever wrote it how. */
export const emailKey = (email: string | null | undefined) => (email ?? '').trim().toLowerCase();

export const hexBytes = async (b: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>))].map((x) => x.toString(16).padStart(2, '0')).join('');
export const hex = (s: string) => hexBytes(new TextEncoder().encode(s));

export type Role = 'owner' | 'admin' | 'member';
/** Who is asking: their id, whether they are MOGA itself, the organizations they belong to with their role in each,
 * and whether they are a person who runs the Hub (staff: org-moga-admin in WorkOS) (who.ts says who). A staff member
 * acting as MOGA is MOGA (id 'moga', admin) with `by` their own id, which the audit trail keeps (audit.ts). */
/** session: the signed-in session the request came with (a hash of its token, cut short): one per sign-in, so one per
 * device or browser; a live sync room counts devices by it (hub/room.ts seat). */
export type Who = { id: string; admin: boolean; orgs?: Record<string, Role>; staff?: boolean; by?: string; session?: string };
/** Whether `who` may run the Hub: MOGA itself, or a person with the org-moga-admin role in MOGA's WorkOS organization (workos.ts). */
export const governs = (who: Who | null | undefined) => !!who && (who.admin || !!who.staff);

export const MAX_COVER = 2 * 1024 * 1024;
/** The picture's type from its first bytes: PNG, JPEG or WebP, or '' for anything else. */
export const imageType = (b: Uint8Array) =>
  b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
    ? 'png'
    : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
      ? 'jpeg'
      : String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP'
        ? 'webp'
        : '';

const avatarUrl = (r: Row, base: string) => {
  const a = r.owner_avatar as string | null | undefined;
  return !a
    ? undefined
    : a.startsWith('avatars/')
      ? `${base}/v1/avatars/${encodeURIComponent(String(r.owner))}?v=${encodeURIComponent(String(r.owner_updated ?? ''))}`
      : a;
};
export { avatarUrl };
/** The columns a query joins from users (as u) to show who published something. */
export const OWNER = `u.name AS owner_name, u.avatar AS owner_avatar, u.updated_at AS owner_updated`;
/** Who published a row (with OWNER's columns): MOGA, or a person with their name and picture. */
export const publisherOf = (r: Row, base: string) =>
  r.owner === 'moga' ? { name: 'MOGA', official: true } : r.owner ? { name: String(r.owner_name || 'someone'), avatar: avatarUrl(r, base) } : undefined;

/** A ranged or whole read of an R2 object that never changes under its key (validator: etag). */
export async function serveImmutable(env: Env, req: Request, key: string, etag: string, type: string, onStart?: () => void): Promise<Response> {
  const ranged = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range') ?? '');
  const ifRange = req.headers.get('if-range');
  const from = ranged && (!ifRange || ifRange === etag) ? Number(ranged[1]) : 0;
  const to = ranged && ranged[2] ? Number(ranged[2]) : undefined;
  const head = { 'content-type': type, 'cache-control': 'no-store', 'accept-ranges': 'bytes', etag, ...cors };
  if (from > 0 || to !== undefined) {
    const whole = env.BLOBS.head ? await env.BLOBS.head(key) : null;
    const size = whole?.size;
    if (size === undefined) return fail(404, 'not found');
    if (from >= size || (to !== undefined && to < from)) return new Response(null, { status: 416, headers: { ...head, 'content-range': `bytes */${size}` } });
    const end = Math.min(size - 1, to ?? size - 1);
    const o = await env.BLOBS.get(key, { range: { offset: from, length: end - from + 1 } });
    if (!o) return fail(404, 'not found');
    if (from === 0) onStart?.();
    return new Response(o.body ?? (await o.arrayBuffer()), {
      status: 206,
      headers: { ...head, 'content-length': String(end - from + 1), 'content-range': `bytes ${from}-${end}/${size}` },
    });
  }
  const o = await env.BLOBS.get(key);
  if (!o) return fail(404, 'not found');
  onStart?.();
  return new Response(o.body ?? (await o.arrayBuffer()), { headers: { ...head, ...(o.size !== undefined ? { 'content-length': String(o.size) } : {}) } });
}
