// ops/speech/files.ts in the tab: the speech model's files kept in the browser's cache (Cache Storage, `moga-speech`)
// rather than the MOGA home, which the tab holds in memory. Each is fetched once, checked against its size and sha256
// before it is kept, and read from the cache after. Progress is told as it arrives; the signal stops it.
import type { SpeechFile } from '../../ops/speech/files-list.ts';
import type { Download } from '../../core/library.ts';

export { SPEECH_FILES, SPEECH_MODEL, SPEECH_BYTES, type SpeechFile } from '../../ops/speech/files-list.ts';

const CACHE = 'moga-speech';
/** What the cache knows to be here, so speechFileHere can answer without waiting. */
const here = new Set<string>();

const keyOf = (f: SpeechFile) => `${location.origin}/speech/${f.sha256}/${f.name}`;

export const speechFileHere = (f: SpeechFile) => here.has(f.sha256);

async function sha256(b: Uint8Array) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>));
  return Array.from(d, (x) => x.toString(16).padStart(2, '0')).join('');
}

export async function speechFile(f: SpeechFile, o: { signal?: AbortSignal; onProgress?: (d: Download) => void } = {}): Promise<Uint8Array> {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(keyOf(f));
  if (hit) {
    const b = new Uint8Array(await hit.arrayBuffer());
    if (b.length === f.size) {
      here.add(f.sha256);
      return b;
    }
    await cache.delete(keyOf(f));
  }
  const res = await fetch(f.url, o.signal ? { signal: o.signal } : {});
  if (!res.ok || !res.body) throw new Error(`${f.name}: the download failed (${res.status})`);
  const b = new Uint8Array(f.size);
  let at = 0;
  const reader = res.body.getReader();
  const started = new Date().toISOString();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > f.size) throw new Error(`${f.name} is larger than ${f.size} bytes: refused`);
    b.set(value, at);
    at += value.length;
    o.onProgress?.({
      id: f.name,
      url: f.url,
      label: f.name,
      status: 'downloading',
      received: at,
      total: f.size,
      attempt: 1,
      rate: 0,
      resumedFrom: 0,
      started,
    } as Download);
  }
  if (at !== f.size) throw new Error(`${f.name} arrived with ${at} of ${f.size} bytes`);
  if ((await sha256(b)) !== f.sha256) throw new Error(`${f.name} is not the file asked for (its sha256 differs)`);
  await cache.put(keyOf(f), new Response(b as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'application/octet-stream' } }));
  here.add(f.sha256);
  return b;
}
