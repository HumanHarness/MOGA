import type { WriteReply } from './opfs-writer.ts';

// A failed worker must never consume another request. Reject all its outstanding
// writes together so the mirror can retry them against a fresh worker.
export function workerWrite(create: () => Worker, limit = 30_000) {
  let worker: Worker | undefined;
  let next = 0;
  const pending = new Map<number, (error?: Error) => void>();
  function stop(w: Worker, error: Error) {
    if (worker !== w) return;
    worker = undefined;
    w.terminate();
    for (const finish of pending.values()) finish(error);
  }
  function start() {
    const w = create();
    w.onerror = (e) => stop(w, new Error(e.message || 'OPFS writer failed'));
    w.onmessageerror = () => stop(w, new Error('Invalid OPFS writer reply'));
    w.onmessage = ({ data }: MessageEvent<WriteReply>) => {
      if (worker !== w) return;
      if (data.quota) pending.get(data.id)?.(new DOMException(data.error, 'QuotaExceededError'));
      else if (data.error !== undefined) stop(w, new Error(data.error));
      else pending.get(data.id)?.();
    };
    return w;
  }
  return async (path: string, data: Uint8Array) => {
    const w = (worker ??= start());
    const id = ++next;
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => stop(w, new Error('OPFS writer timed out')), limit);
      pending.set(id, (error) => {
        clearTimeout(timer);
        pending.delete(id);
        if (error) reject(error);
        else resolve();
      });
      try {
        w.postMessage({ id, path, data });
      } catch (err) {
        stop(w, err as Error);
      }
    });
  };
}
