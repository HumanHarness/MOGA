// What the preview's stage asks the Studio for when it cannot reach MOGA itself (runtime/app-fetch.ts): the phone app's
// stage (studio/in-app.ts inAppStage) has no service worker to the engine page, so the Studio hands it its document and
// media as the web version's does, and fetches the files it asks for (a baked second, its index) from MOGA for it.
import { base, inAppStage, WEB } from '../api';
import { base64 } from './base64';

/** Whether the stage gets its document and media from the Studio instead of fetching them. */
export const handsDoc = () => WEB || !!inAppStage(base());

/** The document the Studio hands to a stage with no engine connection, with any new media files. */
export async function stageDocument(server: string, query: URLSearchParams, handed: ReadonlyMap<string, string>) {
  const r = await fetch(`${server}/api/stage?${query}`);
  const body = (await r.json()) as { doc?: unknown; bakeDoc?: unknown; tokens?: unknown; media?: Record<string, string>; error?: string };
  return { status: r.status, body, files: await filesFor(body.media ?? {}, handed, server) };
}

/** A reference video goes through the same stamped file transfer as media named in a document. */
export async function referenceFiles(server: string, ref: string, handed: ReadonlyMap<string, string>) {
  const rel = ref.replace(/^\.?\//, '');
  const r = await fetch(`${server}/api/media-stamp?${new URLSearchParams({ path: rel })}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const { stamp } = (await r.json()) as { stamp: string };
  return filesFor({ [rel]: stamp }, handed, server);
}

/** The headers of an answer a page reading ranges needs: the file's size (content-range) and its type. */
const kept = (h: Headers) => Object.fromEntries(['content-range', 'content-type'].flatMap((k) => (h.get(k) ? [[k, h.get(k)!]] : [])));

/** Answers the stage's `fetch` (a path relative to the project, a range maybe) with the file's status and bytes. */
export function answerAsk(
  m: { id?: number; url?: string; range?: string },
  post: (m: object) => void,
  read: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  if (typeof m.id !== 'number' || typeof m.url !== 'string') return;
  const id = m.id;
  read(`${base()}/${m.url}`, { cache: 'no-store', ...(m.range ? { headers: { range: m.range } } : {}) })
    .then(async (r) => post({ type: 'fetched', id, status: r.status, headers: kept(r.headers), data: base64(new Uint8Array(await r.arrayBuffer())) }))
    .catch(() => post({ type: 'fetched', id, status: 502 }));
}

/**
 * The web version's media for the stage's frame, which has no origin to fetch from and is sent strings only: each file
 * it does not have yet (by path and stamp, size and time) as a data: URL, which the frame turns into a blob: URL once
 * and keeps (runtime/host.ts "files"). A file goes over once per page, not with every load as when the document carried
 * its media inline.
 */
export async function filesFor(
  media: Record<string, string>,
  handed: ReadonlyMap<string, string>,
  server: string,
): Promise<Record<string, { stamp: string; data: string }>> {
  const owed = Object.entries(media).filter(([rel, stamp]) => handed.get(rel) !== stamp);
  const read = await Promise.all(
    owed.map(async ([rel, stamp]) => {
      const r = await fetch(`${server}/${rel.split('/').map(encodeURIComponent).join('/')}`);
      if (!r.ok) throw new Error(`${rel}: HTTP ${r.status}`);
      // in plain script: the phone app's script engine has no FileReader
      const data = `data:${r.headers.get('content-type') || 'application/octet-stream'};base64,${base64(new Uint8Array(await r.arrayBuffer()))}`;
      return [rel, { stamp, data }] as const;
    }),
  );
  return Object.fromEntries(read);
}

/** Only the mounted Web Studio project preview calls this. Marketplace frames
 * have only their existing read handler. Never forward a method or project URL. */
let inFlight = 0;
export function answerFrame(m: { id: number; url: string; data: string }, server: string, post: (m: object) => void) {
  if (!Number.isSafeInteger(m.id)) return;
  const reply = (status: number) => post({ type: 'fetched', id: m.id, status });
  if (
    typeof m.url !== 'string' ||
    !/^baked\/(engine|pages)\/[0-9a-f]{32}\.rgba\.z$/.test(m.url) ||
    typeof m.data !== 'string' ||
    m.data.length > Math.ceil((64 * 1024 * 1024) / 3) * 4
  )
    return reply(403);
  if (inFlight >= 4) return reply(429);
  try {
    const data = atob(m.data);
    if (data.length < 32 || data.length > 64 * 1024 * 1024 || !data.startsWith('MOG2')) return reply(400);
    const bytes = Uint8Array.from(data, (c) => c.charCodeAt(0));
    const pending = fetch(`${server}/${m.url}`, { method: 'PUT', body: bytes, headers: { 'x-moga-frame': 'confirm' }, redirect: 'error' });
    inFlight++;
    void pending
      .then(
        (r) => reply(r.status === 204 ? 204 : 507),
        () => reply(502),
      )
      .finally(() => {
        inFlight--;
      });
  } catch {
    reply(400);
  }
}
