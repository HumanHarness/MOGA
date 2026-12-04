// The engine page (DP9) for the phone app: MOGA running in a web view the app keeps out of sight, as the web version
// runs it in the tab (boot.ts), without the Studio. The app's native Studio sends each request it would make to
// `moga serve` as a string message (NSH's WebView `postMessage`); the answer goes back the same way, in pieces:
//   → { id, method, url, headers, body? }                 body as base64
//   ← { id, head: [status, headers] }, { id, chunk }…, { id, end: true }    chunk as base64
//   → { id, close: true }                                  the app stopped listening (an event stream it left)
//   ← { ready: true, ms } once MOGA has started, or { failed: message }
// A service worker is not needed here: nothing in this page asks this origin for MOGA's surface.
import { start, contextOf, registry } from './moga.ts';
import { server } from './serve.ts';
import { flush, PROJECT } from './store.ts';
import { setSource } from '../../core/log.ts';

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

async function run() {
  const t0 = performance.now();
  await start();
  setSource('app');
  const handle = server({ registry, projectDir: PROJECT, contextOf });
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
    handle(
      { method: a.method ?? 'GET', url: a.url ?? '/', headers: a.headers ?? {}, body: a.body ? unb64(a.body) : undefined },
      {
        head: (status, headers) => tell({ id: a.id, head: [status, headers] }),
        chunk: (b) => tell({ id: a.id, chunk: b64(b) }),
        end: () => {
          open.delete(a.id);
          tell({ id: a.id, end: true });
          // what the request wrote (a provider's key, a chat) is in the page's storage before the next one
          void flush();
        },
      },
      closed.signal,
    );
  });
  tell({ ready: true, ms: Math.round(performance.now() - t0) });
}

run().catch((e: Error) => tell({ failed: e.message }));
