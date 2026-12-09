// What the preview's stage asks the Studio for when it cannot reach MOGA itself (runtime/app-fetch.ts): the phone app's
// stage (studio/in-app.ts inAppStage) has no service worker to the engine page, so the Studio hands it its document and
// media as the web version's does, and fetches the files it asks for (a baked second, its index) from MOGA for it.
import { base, inAppStage, WEB } from '../api';
import { base64 } from './base64';

/** Whether the stage gets its document and media from the Studio instead of fetching them. */
export const handsDoc = () => WEB || !!inAppStage(base());

/** Answers the stage's `fetch` (a path relative to the project, a range maybe) with the file's status and bytes. */
export function answerAsk(m: { id?: number; url?: string; range?: string }, post: (m: object) => void) {
  if (typeof m.id !== 'number' || typeof m.url !== 'string') return;
  const id = m.id;
  fetch(`${base()}/${m.url}`, { cache: 'no-store', ...(m.range ? { headers: { range: m.range } } : {}) })
    .then(async (r) => post({ type: 'fetched', id, status: r.status, data: base64(new Uint8Array(await r.arrayBuffer())) }))
    .catch(() => post({ type: 'fetched', id, status: 502 }));
}
