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
import { session, type Role } from './space.ts';
import { freshOrgs } from './orgs.ts';

export type D1 = { prepare(sql: string): Stmt; batch(s: Stmt[]): Promise<unknown> };
type Obj = { arrayBuffer(): Promise<ArrayBuffer>; body?: ReadableStream; size?: number };
export type R2 = {
  /** with range, only those bytes (R2's own ranged read); size is the whole object's */
  get(key: string, o?: { range?: { offset: number; length?: number } }): Promise<Obj | null>;
  head?(key: string): Promise<{ size: number } | null>;
  put(key: string, value: Uint8Array, o?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete(keys: string | string[]): Promise<unknown>;
};
type Limiter = { limit(o: { key: string }): Promise<{ success: boolean }> };
export type Env = {
  DB: D1;
  BLOBS: R2;
  RATE?: Limiter;
  /** reads of content-addressed bytes (a chunk, a package blob), limited apart: opening one project fetches a chunk
   * per file, more than RATE allows a minute */
  READS?: Limiter;
  /** MOGA's own key: publishes as "moga" and may act on any package */
  HUB_ADMIN_TOKEN?: string;
  /** WorkOS's API key: organizations, their members and invitations (orgs.ts); without it there are none */
  WORKOS_API_KEY?: string;
  /** the WorkOS client (AuthKit) people sign in with */
  WORKOS_CLIENT_ID?: string;
  /** WorkOS's API (tests point it at a stand-in) */
  WORKOS_API?: string;
  /** esbuild, for live previews: esbuild-wasm on the edge (edge.ts), the npm package on this computer (local.ts) */
  BUILD?: Builder;
  /** how many bytes a person may keep in the cloud unless users.quota says otherwise (default 5 GB) */
  HUB_QUOTA?: string;
  /** live sync's rooms, one Durable Object per synced project (room.ts) */
  ROOMS?: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } };
  /** the spaces whose storage the Hub counts, one Durable Object per person (later per organization) (space.ts) */
  SPACES?: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } };
  /** each package's tally of downloads and module loads, written to D1 once a minute (tally.ts) */
  TALLIES?: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } };
};
export type Ctx = { waitUntil(p: Promise<unknown>): void };

export const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, x-moga-project, range, if-range, x-moga-placeholders, x-moga-placeholder',
  'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'access-control-expose-headers': 'content-length, content-range, accept-ranges, etag, retry-after',
};
export const json = (v: unknown, status = 200, cache = 'public, max-age=30') =>
  new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache, ...cors } });
export const fail = (status: number, error: string) => json({ error }, status, 'no-store');
export const now = () => new Date().toISOString();

export const hexBytes = async (b: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>))].map((x) => x.toString(16).padStart(2, '0')).join('');
export const hex = (s: string) => hexBytes(new TextEncoder().encode(s));

/** Who is asking: their id, whether they are MOGA itself, and the organizations they belong to with their role in each. */
export type Who = { id: string; admin: boolean; orgs?: Record<string, Role> };

/** Whether `who` may act for what `owner` owns: their own, an organization's they belong to (with at least `least`'s
 * role), or anything for MOGA. */
export function may(who: Who | null, owner: string | null | undefined, least: Role = 'member'): boolean {
  if (!who || !owner) return !!who?.admin;
  if (who.admin || owner === who.id) return true;
  const role = who.orgs?.[owner];
  return !!role && RANK[role] >= RANK[least];
}
const RANK: Record<Role, number> = { member: 0, admin: 1, owner: 2 };

/** The space a new project or package goes to: x-moga-space (an organization's id), else the person's own. */
export const spaceOf = (req: Request, who: Who) => req.headers.get('x-moga-space') || who.id;

/** A session token: `mh_<user id>.<secret>` names whose space keeps it; an older one (`mh_<secret>`) is in D1. */
export const SESSION = /^mh_(user_[A-Za-z0-9]+)\.[0-9a-f]{64}$/;

/** Who is asking: MOGA itself (its admin token), someone signed in (a session token), or nobody. A session is checked
 * in its person's own space (space.ts), so asking reads no D1. */
export async function whoIs(req: Request, env: Env): Promise<Who | null> {
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return null;
  if (env.HUB_ADMIN_TOKEN && token === env.HUB_ADMIN_TOKEN) return { id: 'moga', admin: true };
  const h = await hex(token);
  const user = SESSION.exec(token)?.[1];
  if (user && env.SPACES) {
    const s = await session(env, user, 'session', h);
    if (!s.ok) return null;
    return { id: user, admin: false, orgs: await freshOrgs(env, user, s.orgs ?? {}, s.orgsAt ?? null) };
  }
  // a session from before spaces kept them: read in D1 until its person signs in again
  const s = await env.DB.prepare(`SELECT user_id FROM sessions WHERE token_hash = ?`).bind(h).first<{ user_id: string }>();
  return s ? { id: s.user_id, admin: false } : null;
}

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
