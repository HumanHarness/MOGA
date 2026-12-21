import type { Download } from '../../core/library.ts';
import { follows } from './download-key.ts';

type Source = {
  current(): boolean;
  list(signal: AbortSignal): Promise<Download[]>;
  cancel(id: string, signal: AbortSignal): Promise<Download>;
  progress(d: Download): void;
};

const ended = (d: Download) => d.status === 'done' || d.status === 'failed' || d.status === 'cancelled';

// The operation owns the outcome. Even a finished transfer can still fail while installing a package.
export function watchDownload(key: string, source: Source) {
  let id: string | undefined;
  let revision = -1;
  let requested = false;
  let sent = false;
  let closed = false;
  let polling = false;
  const pending = new Map<AbortController, ReturnType<typeof setTimeout>>();
  const close = () => {
    closed = true;
    clearInterval(timer);
    for (const [request, timeout] of pending) {
      clearTimeout(timeout);
      request.abort();
    }
    pending.clear();
  };
  const active = () => {
    if (!closed && !source.current()) close();
    return !closed;
  };
  async function request<T>(send: (signal: AbortSignal) => Promise<T>) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    pending.set(controller, timeout);
    try {
      const aborted = new Promise<undefined>((resolve) => controller.signal.addEventListener('abort', () => resolve(undefined), { once: true }));
      const result = await Promise.race([send(controller.signal), aborted]);
      if (!controller.signal.aborted && active()) return result;
    } catch {
      // A missed observation is retried on the next tick. The operation reports its own errors.
    } finally {
      clearTimeout(timeout);
      pending.delete(controller);
    }
  }
  const stop = () => {
    requested = true;
    const target = id;
    if (!target || sent || !active()) return;
    sent = true;
    void request((signal) => source.cancel(target, signal)).then((reply) => {
      if (!reply) sent = false;
      else hear(reply);
    });
  };
  function hear(d: Download) {
    if (!active() || !follows(key, d.url) || (id ? id !== d.id : ended(d))) return;
    if (d.revision !== undefined && d.revision < revision) return;
    id = d.id;
    revision = d.revision ?? revision;
    if (ended(d)) close();
    else if (requested) stop();
    if (d.status !== 'cancelled' && d.status !== 'failed') source.progress(d);
  }
  const timer = setInterval(async () => {
    if (!active() || polling) return;
    polling = true;
    const all = await request(source.list);
    polling = false;
    if (all) for (const d of all) hear(d);
  }, 300);
  return { hear, stop, close };
}
