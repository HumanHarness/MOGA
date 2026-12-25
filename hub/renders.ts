// Cloud renders (docs/decisions/hub.md#cloud-renders): a video a render wrote, sent to a space so its people download
// it from any computer, whoever rendered it: a person pressing 上传到云端 in the Studio's exports, or an agent rendering
// on another computer and handing the person a link instead of the file. Its bytes are chunks like a save's (PUT
// /v1/chunks/<hash>, the same 32 MB pieces), counted in the space's quota under scope o:<id>; the space lists them
// (space-renders.ts). They are never public: a download link is signed with the render's own secret and lapses.
//
//   POST   /v1/me/renders { name, size, sha256, chunks, type?, project?, composition?, by?, space? }
//                                     lists one as uploading and takes its room before its first chunk; 413 { used,
//                                     quota, need } when it does not fit; answers { render, missing } (signed in)
//   POST   /v1/me/renders/<id>/done   every chunk sent: it is ready; 409 { missing } while some are not   (signed in)
//   GET    /v1/me/renders[?space=]    the space's cloud renders, with used and quota                   (signed in)
//   DELETE /v1/me/renders/<id>        delete it: its bytes come back to the quota                       (signed in)
//   GET    /v1/me/renders/<id>/link[?hours=]  a download link good for hours (1 to 720, default 24): { url, expires }                  (signed in)
//   GET    /v1/renders/<space>/<id>/<name>?t=<expires>.<signature>   the file, as an attachment; Range  (the link)
// Every /v1/me/renders route takes ?space=<org> for an organization's (its members), else the person's own.
import { renderAsk } from './space.ts';
import { chunkSizes } from './ledger.ts';
import { closedSpace, mb, quotaOf } from './plans.ts';
import { cors, fail, json, type Env, type Who } from './base.ts';
import { may, whoIs } from './who.ts';
import type { CloudRender } from './space-renders.ts';

/** As a save's (projects.ts CHUNK, MAX_FILE): pieces of at most 32 MB, a file of at most 2 GB. */
const CHUNK = 32 * 1024 * 1024;
const MAX_FILE = 2 * 1024 ** 3;
const HASH = /^sha256-[0-9a-f]{64}$/;
const RENDER_ID = /^or[a-z2-7]{20}$/;
/** How long a download link works: a day unless asked otherwise, from an hour to 30 days. */
export const LINK_HOURS = { default: 24, min: 1, max: 720 };
/** The media types a cloud render may be: what `render` writes. */
const TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  gif: 'image/gif',
  png: 'image/png',
};

const newId = () => 'or' + [...crypto.getRandomValues(new Uint8Array(20))].map((b) => 'abcdefghijklmnopqrstuvwxyz234567'.charAt(b & 31)).join('');
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/** A file name a download may carry: no path, no control characters, at most 120 characters, a known video type. */
export function renderName(n: unknown): string | null {
  const s = String(n ?? '').trim();
  if (!s || s.length > 120 || /[\\/]/.test(s) || [...s].some((ch) => ch.charCodeAt(0) < 32) || s.startsWith('.')) return null;
  return TYPES[s.split('.').pop()!.toLowerCase()] ? s : null;
}
const typeOf = (name: string) => TYPES[name.split('.').pop()!.toLowerCase()]!;

async function sign(secret: string, what: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(what)));
}

/** The space a request names (?space=), if `who` may act in it. */
function spaceOf(u: URL, who: Who): string | null {
  const s = u.searchParams.get('space') ?? who.id;
  return may(who, s) ? s : null;
}
const quotaFor = (env: Env, who: Who, space: string) => quotaOf(env, space === who.id ? who : { id: space, admin: false });

async function add(env: Env, req: Request, u: URL, who: Who, space: string): Promise<Response> {
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const name = renderName(b?.name);
  if (!name) return fail(400, 'name: the file name, ending in .mp4, .webm, .mov, .gif or .png');
  const size = Number(b?.size);
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_FILE) return fail(400, `size: 1 byte to ${mb(MAX_FILE)}`);
  const chunks = Array.isArray(b?.chunks) ? b.chunks.map(String) : [];
  if (typeof b?.sha256 !== 'string' || !HASH.test(b.sha256)) return fail(400, 'sha256: the whole file (sha256-<hex>)');
  if (chunks.length !== Math.ceil(size / CHUNK) || !chunks.every((c) => HASH.test(c))) return fail(400, "chunks: the file's chunk hashes, in order");
  const opt = (k: string, max: number) => (typeof b?.[k] === 'string' && b[k] && (b[k] as string).length <= max ? (b[k] as string) : null);
  const row = {
    id: newId(),
    name,
    size,
    sha256: b.sha256,
    type: typeOf(name),
    project: opt('project', 64),
    composition: opt('composition', 200),
    by: b?.by === 'agent' ? ('agent' as const) : ('person' as const),
    chunks,
    created: new Date().toISOString(),
    secret: hex(crypto.getRandomValues(new Uint8Array(32))),
  };
  const quota = await quotaFor(env, who, space);
  const r = await renderAsk(env, space, {
    op: 'render_add',
    row,
    limit: quota,
  });
  if (r.missing) return fail(503, 'the Hub is cleaning up a chunk of this file; send it again in a minute');
  if (!r.ok) {
    const closed = await closedSpace(env, space);
    if (closed) return closed;
    const need = r.used + (r.adds ?? 0) - (quota ?? 0);
    return json(
      {
        error: `the cloud space is full: ${mb(r.adds ?? 0)} more does not fit in ${mb(quota ?? 0)}`,
        full: true,
        used: r.used,
        quota,
        need,
      },
      413,
      'no-store',
    );
  }
  const have = await chunkSizes(env, chunks);
  const { secret: _s, ...render } = row;
  return json(
    {
      render: { ...render, state: 'uploading' },
      missing: [...new Set(chunks.filter((c) => !have.get(c)))],
      used: r.used,
      quota,
    },
    201,
    'no-store',
  );
}

async function done(env: Env, space: string, id: string): Promise<Response> {
  const r = (await renderAsk(env, space, { op: 'render', id })).render;
  if (!r) return fail(404, 'no such cloud render');
  if (r.state === 'ready') return json({ render: strip(r) }, 200, 'no-store');
  const have = await chunkSizes(env, r.chunks);
  const missing = [...new Set(r.chunks.filter((c) => !have.get(c)))];
  if (missing.length) return json({ error: 'some chunks are not on the Hub yet', missing }, 409, 'no-store');
  const now = (await renderAsk(env, space, { op: 'render_done', id })).render;
  return json({ render: now ? strip(now) : null }, 200, 'no-store');
}
const strip = ({ secret: _s, ...r }: CloudRender & { secret?: string }) => r;

async function link(env: Env, u: URL, space: string, id: string): Promise<Response> {
  const r = (await renderAsk(env, space, { op: 'render', id })).render;
  if (!r || r.state !== 'ready') return fail(404, 'no such cloud render');
  const hours = Number(u.searchParams.get('hours') ?? LINK_HOURS.default);
  if (!Number.isInteger(hours) || hours < LINK_HOURS.min || hours > LINK_HOURS.max) return fail(400, 'hours: a whole number from 1 to 720');
  const expires = Date.now() + hours * 3_600_000;
  const sig = await sign(r.secret, `${space}/${id}/${expires}`);
  const url = `${u.origin}/v1/renders/${encodeURIComponent(space)}/${id}/${encodeURIComponent(r.name)}?t=${expires}.${sig}`;
  return json({ url, expires: new Date(expires).toISOString() }, 200, 'no-store');
}

/** The file behind a download link: its chunks one after another, or the byte range asked for. */
async function file(env: Env, req: Request, u: URL, space: string, id: string): Promise<Response> {
  const [exp, sig] = (u.searchParams.get('t') ?? '').split('.');
  const expires = Number(exp);
  if (!sig || !Number.isSafeInteger(expires)) return fail(403, 'this link is not signed');
  if (expires < Date.now()) return fail(410, 'this download link has lapsed: ask for a new one');
  const r = (await renderAsk(env, space, { op: 'render', id })).render;
  if (!r || r.state !== 'ready' || (await sign(r.secret, `${space}/${id}/${expires}`)) !== sig) return fail(404, 'no such cloud render');
  const etag = `"${r.sha256}"`;
  const ranged = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range') ?? '');
  const ifRange = req.headers.get('if-range');
  const from = ranged && (!ifRange || ifRange === etag) ? Number(ranged[1]) : 0;
  const to = ranged && (!ifRange || ifRange === etag) && ranged[2] ? Math.min(Number(ranged[2]), r.size - 1) : r.size - 1;
  const head: Record<string, string> = {
    ...cors,
    'content-type': r.type,
    'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(r.name)}`,
    'cache-control': 'private, no-store',
    'accept-ranges': 'bytes',
    etag,
  };
  if (from >= r.size || to < from)
    return new Response(null, {
      status: 416,
      headers: { ...head, 'content-range': `bytes */${r.size}` },
    });
  // the chunks that hold [from, to], each read only for its part
  const parts: { key: string; offset: number; length: number }[] = [];
  for (let i = Math.floor(from / CHUNK); i * CHUNK <= to; i++) {
    const start = Math.max(from, i * CHUNK);
    const end = Math.min(to, (i + 1) * CHUNK - 1, r.size - 1);
    parts.push({
      key: `chunks/${r.chunks[i]!.slice(7)}`,
      offset: start - i * CHUNK,
      length: end - start + 1,
    });
  }
  let n = 0;
  const body = new ReadableStream<Uint8Array>({
    async pull(c) {
      const p = parts[n++];
      if (!p) return c.close();
      const whole = p.offset === 0 && p.length === CHUNK;
      const o = await env.BLOBS.get(p.key, whole ? undefined : { range: { offset: p.offset, length: p.length } });
      if (!o) return c.error(new Error(`a piece of ${r.name} is missing`));
      c.enqueue(new Uint8Array(await o.arrayBuffer()));
    },
  });
  const length = String(to - from + 1);
  if (ranged && (from > 0 || to < r.size - 1))
    return new Response(body, {
      status: 206,
      headers: {
        ...head,
        'content-length': length,
        'content-range': `bytes ${from}-${to}/${r.size}`,
      },
    });
  return new Response(body, { headers: { ...head, 'content-length': length } });
}

export async function renderRoute(req: Request, env: Env, u: URL): Promise<Response | null> {
  const path = u.pathname;
  const m = req.method;
  const dl = /^\/v1\/renders\/([^/]+)\/([^/]+)\/[^/]+$/.exec(path);
  if (dl) {
    if (m !== 'GET' && m !== 'HEAD') return fail(405, 'method not allowed');
    const id = dl[2]!;
    return RENDER_ID.test(id) ? file(env, req, u, decodeURIComponent(dl[1]!), id) : fail(404, 'no such cloud render');
  }
  const me = /^\/v1\/me\/renders(?:\/([^/]+)(?:\/(done|link))?)?$/.exec(path);
  if (!me) return null;
  const who = await whoIs(req, env);
  if (!who) return fail(401, 'sign in first (hub_sign_in)');
  const space = spaceOf(u, who);
  if (!space) return fail(404, 'no such organization');
  const [, id, action] = me;
  if (!id) {
    if (m === 'POST') return add(env, req, u, who, space);
    if (m !== 'GET') return fail(405, 'method not allowed');
    const a = await renderAsk(env, space, { op: 'renders' });
    return json(
      {
        renders: a.renders ?? [],
        used: a.used,
        quota: await quotaFor(env, who, space),
      },
      200,
      'no-store',
    );
  }
  if (!RENDER_ID.test(id)) return fail(404, 'no such cloud render');
  if (action === 'done' && m === 'POST') return done(env, space, id);
  if (action === 'link' && m === 'GET') return link(env, u, space, id);
  if (!action && m === 'DELETE') {
    const had = (await renderAsk(env, space, { op: 'render', id })).render;
    if (!had) return fail(404, 'no such cloud render');
    const r = await renderAsk(env, space, { op: 'render_drop', id });
    return json({ id, deleted: true, used: r.used }, 200, 'no-store');
  }
  return fail(405, 'method not allowed');
}
