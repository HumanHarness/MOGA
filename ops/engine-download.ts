import { Effect, Schedule } from 'effect';

class Temporary extends Error {}

/** Keep one build on disk. A storage failure must not prevent a preview. */
export function engineDownload(path: string, digest: string) {
  let pending: Promise<ArrayBuffer> | undefined;
  async function valid(bytes: ArrayBuffer) {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return Array.from(hash, (n) => n.toString(16).padStart(2, '0')).join('') === digest;
  }
  const transfer = Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(path, { signal, credentials: 'omit', redirect: 'error' });
      if (response.status !== 200) {
        void response.body?.cancel().catch(() => {});
        const message = 'Engine HTTP ' + response.status;
        if (response.status >= 500 || [408, 429].includes(response.status)) throw new Temporary(message);
        throw new Error(message);
      }
      const bytes = await response.arrayBuffer();
      if (!(await valid(bytes))) throw new Error('Invalid engine build');
      return bytes;
    },
    catch: (e) => e,
  }).pipe(
    Effect.retry({ schedule: Schedule.exponential(300), times: 2, while: (e) => e instanceof Temporary || e instanceof TypeError }),
    Effect.timeout('60 seconds'),
  );
  async function read() {
    let cache: Cache | undefined;
    try {
      cache = await caches.open('moga-engine-v1');
      const hit = await cache.match(path);
      if (hit) {
        const bytes = await hit.arrayBuffer();
        if (await valid(bytes)) return bytes;
        await cache.delete(path);
      }
    } catch {
      // Private browsing and constrained storage may deny access.
    }
    const bytes = await Effect.runPromise(transfer);
    if (cache) {
      try {
        await cache.put(path, new Response(bytes, { headers: { 'Content-Type': 'application/wasm' } }));
        for (const key of await cache.keys()) if (new URL(key.url).pathname !== path) await cache.delete(key);
      } catch {
        // Keep the verified bytes in this page even when the quota is full.
      }
    }
    return bytes;
  }
  return () => {
    pending ??= (globalThis.navigator?.locks ? navigator.locks.request('moga-engine-v1', read) : read()).catch((e) => {
      pending = undefined;
      throw e;
    });
    return pending;
  };
}
