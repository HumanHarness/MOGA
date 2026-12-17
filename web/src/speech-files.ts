// ops/speech/files.ts in the tab: the speech model's files kept in the browser's cache (Cache Storage, `moga-speech`)
// rather than the MOGA home, which the tab holds in memory. Each is fetched once, checked against its size and sha256
// before it is kept, and read from the cache after.
import { SPEECH_FILES, speechUrl, type SpeechFile } from '../../ops/speech/files-list.ts';
import { download, type Download } from '../../ops/download.ts';

export { SPEECH_FILES, SPEECH_MODEL, SPEECH_BYTES, type SpeechFile } from '../../ops/speech/files-list.ts';

const CACHE = 'moga-speech';
/** What this tab has read or kept already, so it is not looked up again. */
const here = new Set<string>();

const keyOf = (f: SpeechFile) => `${location.origin}/speech/${f.sha256}/${f.name}`;

/** Bytes still to fetch before the model can run in this browser: 0 once every file is in the cache. A file is put in
 * the cache only after its sha256 is checked, so being there is enough. */
export async function speechBytesMissing(): Promise<number> {
  const cache = await caches.open(CACHE);
  let n = 0;
  for (const f of Object.values(SPEECH_FILES)) if (!here.has(f.sha256) && !(await cache.match(keyOf(f)))) n += f.size;
  return n;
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
  // the same download every other file takes (ops/download.ts): listed with its progress, retried, resumed and
  // cancellable, and handed over only once its size and sha256 are right
  const b = await download(speechUrl(f), { label: f.name, size: f.size, sha256: f.sha256, key: `speech-${f.sha256.slice(0, 16)}`, ...o });
  await cache.put(keyOf(f), new Response(b as Uint8Array<ArrayBuffer>, { headers: { 'content-type': 'application/octet-stream' } }));
  here.add(f.sha256);
  return b;
}
