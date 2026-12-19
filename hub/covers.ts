// A package's pictures on MOGA Hub (DP14): the covers packed with each version, the one its publisher chose, and a
// thumbnail of each (640 pixels wide, WebP: ops/thumb.ts), which a card shows instead of the 1920×1080 picture. The
// publisher's MOGA makes the thumbnails and sends them after the cover; the Hub only checks and keeps them
// (docs/decisions/hub.md#thumbnails). The routes are listed in worker.ts.
import { MAX_THUMB } from '../ops/thumb-file.ts';
import { serveImmutable, cors, fail, hexBytes, imageType, json, type Env, type Who } from './base.ts';
import { may, whoIs } from './who.ts';

/** A ThumbHash in base64 (about 25 bytes; ops/placeholder.ts): the publisher's MOGA works it out from the picture. */
export const PLACEHOLDER = /^[A-Za-z0-9+/]{7,64}={0,2}$/;
/** The placeholders a publish sends in its header, `{ "light": "…", "dark": "…" }`: only well-formed ones are kept. */
const sentPlaceholders = (req: Request): Record<string, string> => {
  try {
    const v = JSON.parse(req.headers.get('x-moga-placeholders') ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(v).filter(([k, p]) => (k === 'light' || k === 'dark') && typeof p === 'string' && PLACEHOLDER.test(p))) as Record<
      string,
      string
    >;
  } catch {
    return {};
  }
};

/** The placeholders sent with a publish, for the covers it packs, as stored (null: none). */
export const placeholdersJson = (req: Request, previews: Record<string, unknown>) => {
  const p = Object.fromEntries(Object.entries(sentPlaceholders(req)).filter(([k]) => `${k}.png` in previews));
  return Object.keys(p).length ? JSON.stringify(p) : null;
};

async function preview(env: Env, hash: string, file: string): Promise<Response> {
  if (!/^sha256-[0-9a-f]{64}$/.test(hash) || !/^(light|dark)\.(png|640\.webp)$/.test(file)) return fail(400, 'not a preview');
  const o = await env.BLOBS.get(`previews/${hash}/${file}`);
  if (!o) return fail(404, 'no such preview');
  // a thumbnail's URL names its content (the listing's ?v=), so it is cached for good
  if (file.endsWith('.webp'))
    return new Response(await o.arrayBuffer(), { headers: { 'content-type': 'image/webp', 'cache-control': 'public, max-age=31536000, immutable', ...cors } });
  // a cover can be replaced (it is outside the package hash), so it is cached for an hour, not for good
  return new Response(await o.arrayBuffer(), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=3600', ...cors } });
}

async function cover(env: Env, key: string): Promise<Response> {
  if (!/^covers\/[a-z0-9-]+\/[0-9a-f]{32}\.(png|jpeg|webp|640\.webp)$/.test(key)) return fail(400, 'not a cover');
  const o = await env.BLOBS.get(key);
  if (!o) return fail(404, 'no such cover');
  return new Response(await o.arrayBuffer(), {
    headers: { 'content-type': `image/${key.split('.').pop()}`, 'cache-control': 'public, max-age=31536000, immutable', ...cors },
  });
}

const isWebp = (b: Uint8Array) => b.length <= MAX_THUMB && imageType(b) === 'webp';
/** The start of a thumbnail's sha256: its URL's ?v=. */
const thumbVersion = async (b: Uint8Array) => (await hexBytes(b)).slice(0, 12);

/** Keeps a packed cover's thumbnail (ops/thumb.ts): the publisher's MOGA sends it after the package, as MOGA's backfill
 * does for one published before. Every version with this content shows it. */
async function setThumb(env: Env, req: Request, who: Who, hash: string, file: string): Promise<Response> {
  const m = /^(light|dark)\.640\.webp$/.exec(file);
  if (!/^sha256-[0-9a-f]{64}$/.test(hash) || !m) return fail(400, 'not a thumbnail');
  const v = await env.DB.prepare(`SELECT v.name, v.previews, v.thumbs, p.owner FROM versions v JOIN packages p ON p.name = v.name WHERE v.hash = ? LIMIT 1`)
    .bind(hash)
    .first<{ name: string; previews: string | null; thumbs: string | null; owner: string | null }>();
  if (!v) return fail(404, `no package version ${hash}`);
  if (!may(who, String(v.owner))) return fail(403, `${v.name} belongs to someone else`);
  if (!(JSON.parse(v.previews ?? '[]') as string[]).includes(`${m[1]}.png`)) return fail(409, `${v.name} has no ${m[1]} cover`);
  const b = new Uint8Array(await req.arrayBuffer());
  if (!isWebp(b)) return fail(400, `a thumbnail is a WebP of at most ${MAX_THUMB / 1024} KB`);
  await env.BLOBS.put(`previews/${hash}/${file}`, b, { httpMetadata: { contentType: 'image/webp' } });
  const thumbs = { ...(JSON.parse(v.thumbs ?? '{}') as Record<string, string>), [m[1]]: await thumbVersion(b) };
  await env.DB.prepare(`UPDATE versions SET thumbs = ? WHERE hash = ?`).bind(JSON.stringify(thumbs), hash).run();
  return json({ name: v.name, hash, thumbs: Object.keys(thumbs) }, 200, 'no-store');
}

/** Keeps a chosen cover's thumbnail, named after the cover, so it is only ever kept for the cover it was made from. */
async function setCoverThumb(env: Env, req: Request, who: Who, key: string): Promise<Response> {
  const m = /^(covers\/[a-z0-9-]+\/[0-9a-f]{32})\.640\.webp$/.exec(key);
  if (!m) return fail(400, 'not a thumbnail');
  const p = await env.DB.prepare(`SELECT name, owner FROM packages WHERE cover IN (?, ?, ?)`)
    .bind(...['png', 'jpeg', 'webp'].map((t) => `${m[1]}.${t}`))
    .first<{ name: string; owner: string | null }>();
  if (!p) return fail(404, 'no package has that cover');
  if (!may(who, String(p.owner))) return fail(403, `${p.name} belongs to someone else`);
  const b = new Uint8Array(await req.arrayBuffer());
  if (!isWebp(b)) return fail(400, `a thumbnail is a WebP of at most ${MAX_THUMB / 1024} KB`);
  await env.BLOBS.put(key, b, { httpMetadata: { contentType: 'image/webp' } });
  await env.DB.prepare(`UPDATE packages SET cover_thumb = ? WHERE name = ?`).bind(key, p.name).run();
  return json({ name: p.name, thumb: key }, 200, 'no-store');
}

// Serve a layer's rendered preview independently of its source archive and download counter.
async function layerClip(env: Env, req: Request, hash: string): Promise<Response> {
  if (!/^sha256-[0-9a-f]{64}$/.test(hash)) return fail(400, 'invalid hash');
  const key = 'previews/' + hash + '/clip.mp4';
  if (req.method !== 'GET' && req.method !== 'PUT') return fail(405, 'method not allowed');
  const v = await env.DB.prepare(
    "SELECT p.owner,v.name FROM versions v JOIN packages p ON p.name=v.name WHERE v.hash=? AND p.kind='source' AND v.state IN ('listed','pending') LIMIT 1",
  )
    .bind(hash)
    .first<{ name: string; owner: string | null }>();
  if (!v) return fail(404, 'no source package');
  if (req.method === 'GET') return serveImmutable(env, req, key, '"' + hash + '-clip"', 'video/mp4');
  const who = await whoIs(req, env);
  if (!who) return fail(401, 'sign in first');
  if (!may(who, String(v.owner))) return fail(403, 'not the publisher');
  const length = Number(req.headers.get('content-length'));
  if (!length || length > 4 * 1024 * 1024 || req.headers.get('content-type') !== 'video/mp4') return fail(400, 'expected MP4 up to 4 MiB');
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length !== length || bytes.length < 24 || String.fromCharCode(...bytes.slice(4, 8)) !== 'ftyp') return fail(400, 'invalid MP4');
  const previous = await env.BLOBS.get(key);
  if (previous) {
    if ((await hexBytes(new Uint8Array(await previous.arrayBuffer()))) !== (await hexBytes(bytes))) return fail(409, 'preview already exists');
  } else await env.BLOBS.put(key, bytes, { httpMetadata: { contentType: 'video/mp4' } });
  await env.DB.prepare(
    "UPDATE versions SET previews=json_insert(coalesce(previews,'[]'),'$[#]','clip.mp4') WHERE hash=? AND NOT EXISTS (SELECT 1 FROM json_each(versions.previews) WHERE value='clip.mp4')",
  )
    .bind(hash)
    .run();
  return json({ hash }, 200, 'no-store');
}

/** The covers' routes: GET a packed cover, a chosen one or a thumbnail of either; PUT a thumbnail. Null for anything else. */
export async function coverRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  const pv = /^\/v1\/previews\/([^/]+)\/([^/]+)$/.exec(u.pathname);
  const cv = u.pathname.startsWith('/v1/covers/') ? u.pathname.slice('/v1/'.length) : null;
  if (!pv && !cv) return null;
  if (pv?.[2] === 'clip.mp4') return layerClip(env, req, pv[1]!);
  if (req.method === 'GET') return pv ? preview(env, pv[1]!, pv[2]!) : cover(env, cv!);
  if (req.method !== 'PUT') return fail(405, 'method not allowed');
  const who = await whoIs(req, env);
  if (!who) return fail(401, 'sign in first (or send with MOGA_HUB_TOKEN)');
  return pv ? setThumb(env, req, who, pv[1]!, pv[2]!) : setCoverThumb(env, req, who, cv!);
}
