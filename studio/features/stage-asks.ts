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
