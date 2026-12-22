import type { WriteReply } from './opfs-writer.ts';

// A failed worker must never consume another request. Reject all its outstanding
// writes together so the mirror can retry them against a fresh worker.
export function workerWrite(create: () => Worker) {
  let worker: Worker | undefined;
  let next = 0;
  const pending = new Map<number, (error?: Error) => void>();
  function stop(w: Worker, error: Error) {
    if (worker !== w) return;
    worker = undefined;
    w.terminate();
    for (const finish of pending.values()) finish(error);
  }
  function fail(w: Worker, id: number, error: Error) {
    if (!pending.has(id)) return;
    pending.get(id)!(error);
    if (!pending.size) stop(w, error);
  }
  function start() {
    const w = create();
    w.onerror = (e) => stop(w, new Error(e.message || 'OPFS writer failed'));
    w.onmessageerror = () => stop(w, new Error('Invalid OPFS writer reply'));
    w.onmessage = ({ data }: MessageEvent<WriteReply>) => {
      if (worker !== w) return;
      if (data.quota) pending.get(data.id)?.(new DOMException(data.error, 'QuotaExceededError'));
      else if (data.error !== undefined) fail(w, data.id, new Error(data.error));
      else pending.get(data.id)?.();
    };
    return w;
  }
  return async (path: string, data: Uint8Array) => {
    const w = (worker ??= start());
    const id = ++next;
    return new Promise<void>((resolve, reject) => {
      // Only the receipt has a deadline. Terminating a worker cannot retract
      // a move already handed to OPFS. Hold the queue until its reply.
      pending.set(id, (error) => {
        pending.delete(id);
        if (error) reject(error);
        else resolve();
      });
      try {
        w.postMessage({ id, path, data });
      } catch (err) {
        fail(w, id, err as Error);
      }
    });
  };
}
