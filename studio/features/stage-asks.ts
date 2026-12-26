// What the preview's stage asks the Studio for when it cannot reach MOGA itself (runtime/app-fetch.ts): the engine's page
// asks for every file it reads in the web version, where it is in a frame of no origin, and in the phone app, whose web
// views have no service worker.
import { base } from '../api';
import { toBase64 } from '../../core/base64.ts';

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
    .then(async (r) => post({ type: 'fetched', id, status: r.status, headers: kept(r.headers), data: toBase64(new Uint8Array(await r.arrayBuffer())) }))
    .catch(() => post({ type: 'fetched', id, status: 502 }));
}

/** Answers the stage's `clock` at this page's next display frame, which a frame inside it may hear of late
 * (runtime/page-clock.ts). */
export function answerClock(post: (m: object) => void) {
  requestAnimationFrame(() => post({ type: 'tick' }));
}
