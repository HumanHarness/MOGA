// The page's side of MOGA's engine in a worker (engine-worker.ts, docs: "Web engine in a worker"), for the web
// Studio's tab (boot.ts) and the phone app's engine page (engine.ts): the page starts the worker, answers what needs
// its document (an export's <Html> pages), and hands it each request the service worker
// forwards, with the port its answer streams back on.
import { addSink } from '../../core/log.ts';
import { channel } from './rpc.ts';
import { netHandlers } from './app-net.ts';
import { pagesHandlers } from './pages-host.ts';
import { registerServiceWorker } from './sw-register.ts';
import { settingsText } from './words.ts';
import { pageGuard } from './leave-guard.ts';
import type { Heard } from './local-copy.ts';

/** A request as serve.ts takes it; its answer streams on the port that comes with it. */
export type EngineAsk = { moga: 'request'; method: string; url: string; headers: Record<string, string>; body?: ArrayBuffer };

/** The worker itself could not run (its script did not load or threw at the top), not MOGA failing to start in it. */
export class WorkerUnavailable extends Error {}

/** Whether the engine runs in a worker: not where the page asks for it in itself (?engine=page) or has no workers. */
export const engineInWorker = () => new URLSearchParams(location.search).get('engine') !== 'page' && typeof Worker !== 'undefined';

/** Starts MOGA in a worker and resolves once it has started. `app`: the phone app's engine page, whose log lines say
 * so, which sends no analytics of its own (the app does) and whose plain-http requests the app sends (app-net.ts).
 * `starting`: the worker is made and starts the project. */
export async function startEngineWorker({ app = false, starting }: { app?: boolean; starting?: () => void } = {}): Promise<Worker> {
  await registerServiceWorker();
  const worker = new Worker(new URL('./engine-worker.ts', import.meta.url), { type: 'module', name: 'moga-engine' });
  channel(worker, { ...pagesHandlers, ...(app ? netHandlers : {}) });
  // this page's own log lines (a crash noticed at start, a stage's error) go to the engine, whose log a report sends
  addSink((e) => worker.postMessage({ moga: 'log', entry: e }));
  starting?.();
  // a change only in the tab asks before the tab closes; the mark of what storage keeps stays for the next start
  const guard = pageGuard();
  worker.addEventListener('message', (e: MessageEvent) => {
    const d = e.data as { moga?: string } & Heard;
    if (d?.moga === 'local') guard.hear({ unsaved: d.unsaved, ...(d.kept !== undefined ? { kept: d.kept } : {}) });
  });
  const started = new Promise<void>((ok, fail) => {
    const on = (e: MessageEvent) => {
      const d = e.data as { moga?: string; error?: string; hubUrl?: string };
      if (d?.moga === 'started') {
        (globalThis as { mogaHubUrl?: string }).mogaHubUrl = d.hubUrl;
        ok();
      } else if (d?.moga === 'failed') fail(new Error(d.error));
      else return;
      worker.removeEventListener('message', on);
    };
    worker.addEventListener('message', on);
    worker.addEventListener('error', (e) => fail(new WorkerUnavailable(e.message || 'the engine worker failed to start')), { once: true });
  });
  worker.postMessage({ moga: 'start', search: location.search, settings: settingsText(), app, kept: guard.kept() });
  // the Studio's language, picked in Settings (its frame writes localStorage; this page hears it)
  addEventListener('storage', () => worker.postMessage({ moga: 'settings', settings: settingsText() }));
  // a page left may be kept for the back button with its worker stopped: what the next page needs is let go first
  addEventListener('pagehide', () => worker.postMessage({ moga: 'leave' }));
  await started;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) worker.postMessage({ moga: 'resume' });
  });
  navigator.serviceWorker?.addEventListener('message', (e: MessageEvent) => {
    const d = e.data as EngineAsk;
    if (d?.moga !== 'request') return;
    worker.postMessage(d, [e.ports[0]]);
  });
  navigator.serviceWorker?.startMessages();
  return worker;
}

/** One request to the engine in `worker`: its answer, head, chunks and end, as serve.ts streams it. Abort `closed` when
 * the asker stops listening (an event stream it left). */
export function askEngine(
  worker: Worker,
  ask: Omit<EngineAsk, 'moga'>,
  to: { head(status: number, headers: Record<string, string>): void; chunk(b: Uint8Array): void; end(): void },
  closed: AbortSignal,
) {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = (m: MessageEvent) => {
    const d = m.data as { head?: [number, Record<string, string>]; chunk?: Uint8Array; end?: true };
    if (d.head) to.head(...d.head);
    else if (d.chunk) to.chunk(d.chunk);
    else if (d.end) {
      port1.close();
      to.end();
    }
  };
  closed.addEventListener('abort', () => port1.postMessage('close'), { once: true });
  worker.postMessage({ moga: 'request', ...ask }, [port2, ...(ask.body ? [ask.body] : [])]);
}
