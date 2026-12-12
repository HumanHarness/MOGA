// The engine page (DP9) for the phone app: MOGA running in a web view the app keeps out of sight, as the web version
// runs it in the tab (boot.ts), without the Studio. The app's native Studio sends each request it would make to
// `moga serve` as a string message (NSH's WebView `postMessage`); the answer goes back the same way, in pieces:
//   → { id, method, url, headers, body? }                 body as base64
//   ← { id, head: [status, headers] }, { id, chunk }…, { id, end: true }    chunk as base64
//   → { id, close: true }                                  the app stopped listening (an event stream it left)
//   ← { ready: true, ms } once MOGA has started, or { failed: message }
// The stage is a web view of its own on this origin (/p/<id>/runtime/stage.html): what it asks for (/api/stage, the
// media) goes through the service worker (sw.ts) to this page, as the web version's stage reaches its tab.
// A model on the local network (a plain-http address) is called by the app, as this https page's web view refuses one
// (app-net.ts): the app says it can with { can: ['net'] } once this page is ready, and answers each { net: id, … }.
// MOGA runs in a worker of this page, as in the web version's tab (engine-host.ts): a large media file is read from
// browser storage a range at a time instead of held in the web view's memory, which iOS ends a web view for. A web view
// without module workers, or ?engine=page, runs it in the page.
import { setSource } from '../../core/log.ts';
import { askEngine, engineInWorker, startEngineWorker, WorkerUnavailable } from './engine-host.ts';
import { answerHere } from './engine-fetch.ts';
import { appSends, askApp, fetchVia, heardNet, netTo, stopApp } from './app-net.ts';

type Ask = { id: number; method?: string; url?: string; headers?: Record<string, string>; body?: string; close?: true };
type Host = { nsh?: { postMessage(s: string): void } };

// NSH's web target (the Studio's tests) gives a page it loads by URL no `window.nsh`: it hands the page a port instead,
// in the first message from the frame's parent that carries one, as its own bridge script does (web-bridge.js)
let port: MessagePort | null = null;
const early: string[] = [];
addEventListener('message', (e: MessageEvent) => {
  if (port || e.source !== parent || !e.ports[0]) return;
  e.stopImmediatePropagation();
  port = e.ports[0];
  for (const s of early.splice(0)) port.postMessage(s);
});
/** To the app: NSH's web view, the port its web target handed over, or else the parent window (a plain page). */
const tell = (m: object) => {
  const s = JSON.stringify(m);
  const h = (globalThis as Host).nsh;
  if (h) return h.postMessage(s);
  if (port) return port.postMessage(s);
  early.push(s);
  if (parent !== window) parent.postMessage(s, '*');
};

const b64 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;

type Request = { method: string; url: string; headers: Record<string, string>; body?: ArrayBuffer };
type To = { head(status: number, headers: Record<string, string>): void; chunk(b: Uint8Array): void; end(): void };
type Answer = (r: Request, to: To, closed: AbortSignal) => void;

/** MOGA, started in a worker of this page or in the page, as what answers a request. */
async function engine(): Promise<Answer> {
  if (engineInWorker()) {
    try {
      const worker = await startEngineWorker({ app: true });
      const answer: Answer = (r, to, closed) => askEngine(worker, r, to, closed);
      answerHere(answer);
      return answer;
    } catch (e) {
      // a web view whose worker cannot run MOGA's script still has the app's engine, in the page as before
      if (!(e instanceof WorkerUnavailable)) throw e;
      console.warn(`engine: ${e.message}; MOGA runs in the page`);
    }
  }
  const [{ start, contextOf, registry }, { server }, { flush, PROJECT }, { route }] = await Promise.all([
    import('./moga.ts'),
    import('./serve.ts'),
    import('./store.ts'),
    import('../../agent/providers.ts'),
  ]);
  // MOGA in this page: its plain-http requests go to the app straight from here
  const viaApp = fetchVia(askApp, stopApp);
  route.by = (url) => (appSends(url) ? viaApp : null);
  await start(() => {}, { app: true });
  const handle = server({ registry, projectDir: PROJECT, contextOf });
  const answer: Answer = (r, to, closed) =>
    handle(
      r,
      {
        ...to,
        end: () => {
          to.end();
          // what the request wrote (a provider's key, a chat) is in the page's storage before the next one
          void flush();
        },
      },
      closed,
    );
  hearWorker(answer);
  answerHere(answer);
  return answer;
}

type WorkerAsk = Request & { moga: 'request' };
/** Requests the service worker forwards from the stage's web view, answered over the port that comes with each (the
 * engine in a worker hears them itself: engine-host.ts). */
function hearWorker(answer: Answer) {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', (e: MessageEvent) => {
    const d = e.data as WorkerAsk;
    if (d?.moga !== 'request') return;
    const port = e.ports[0]!;
    const closed = new AbortController();
    port.onmessage = (m) => m.data === 'close' && closed.abort();
    answer(
      d,
      {
        head: (status, headers) => port.postMessage({ head: [status, headers] }),
        chunk: (b) => port.postMessage({ chunk: b }),
        end: () => port.postMessage({ end: true }),
      },
      closed.signal,
    );
  });
  navigator.serviceWorker.startMessages();
}

netTo(tell);
// the app's word on what it sends for this page, heard from the start: it may come before MOGA has started
addEventListener('message', (e: MessageEvent) => {
  if (typeof e.data !== 'string') return;
  let m: unknown;
  try {
    m = JSON.parse(e.data);
  } catch {
    return;
  }
  if (m && typeof m === 'object') heardNet(m);
});

async function run() {
  const t0 = performance.now();
  setSource('app');
  const answer = await engine();
  const open = new Map<number, AbortController>();
  addEventListener('message', (e: MessageEvent) => {
    if (typeof e.data !== 'string') return;
    let a: Ask;
    try {
      a = JSON.parse(e.data) as Ask;
    } catch {
      return;
    }
    if (typeof a.id !== 'number') return;
    if (a.close) return open.get(a.id)?.abort();
    const closed = new AbortController();
    open.set(a.id, closed);
    answer(
      { method: a.method ?? 'GET', url: a.url ?? '/', headers: a.headers ?? {}, body: a.body ? unb64(a.body) : undefined },
      {
        head: (status, headers) => tell({ id: a.id, head: [status, headers] }),
        chunk: (b) => tell({ id: a.id, chunk: b64(b) }),
        end: () => {
          open.delete(a.id);
          tell({ id: a.id, end: true });
        },
      },
      closed.signal,
    );
  });
  // what this web view gives MOGA, for the app's log: no service worker (a WKWebView gives one only to the domains an app
  // binds) leaves the stage asking the app instead (studio/in-app.ts inAppStage)
  tell({ ready: true, ms: Math.round(performance.now() - t0), serviceWorker: 'serviceWorker' in navigator, worker: engineInWorker() });
}

run().catch((e: Error) => tell({ failed: e.message }));
