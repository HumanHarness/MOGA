// Requests the phone app sends for its engine page (DP9, engine.ts): the page is https (app.trymoga.app), so its web
// view refuses a plain-http address as mixed content, and a model served on the local network (Ollama or LM Studio on
// another computer, `http://192.168.1.20:11434/v1`) is one. The app's own fetch has no such rule, so the engine hands
// it the request and gets the whole answer back (a model's reply is one JSON body, never a stream: api-chat.ts).
//   page → app { net: id, method, url, headers, body? }        body as base64
//   app → page { net: id, status, headers, body }  or  { net: id, error }
//   page → app { net: id, close: true }                       stopped (the person stopped the turn)
//   app → page { can: ['net'] }                               once the page said it is ready; an older app says nothing
// In a worker the engine asks its page (`net.fetch`, `net.close`), which asks the app.
import { moving } from './rpc.ts';

export type NetAsk = { method: string; url: string; headers: Record<string, string>; body?: string };
export type NetAnswer = { status: number; headers: Record<string, string>; body: ArrayBuffer };

/** An address the engine page's web view refuses and the app sends instead: plain http. */
export const appSends = (url: string) => url.startsWith('http:');

const b64 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;

let seq = 0;
/** A `fetch` that hands each request to `ask` (keyed by an id of its own) and tells `stop` when its signal aborts. */
export function fetchVia(ask: (id: number, a: NetAsk) => Promise<NetAnswer>, stop: (id: number) => void): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const aborted = () => new DOMException('The operation was aborted.', 'AbortError');
    const signal = init?.signal;
    if (signal?.aborted) throw aborted();
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    const raw = init?.body;
    const body = raw == null ? undefined : b64(new Uint8Array(await new Response(raw).arrayBuffer()));
    const id = ++seq;
    const answer = ask(id, { method: init?.method ?? 'GET', url, headers, ...(body ? { body } : {}) });
    const r = signal
      ? await new Promise<NetAnswer>((ok, fail) => {
          const off = () => {
            stop(id);
            fail(aborted());
          };
          signal.addEventListener('abort', off, { once: true });
          answer.then(ok, fail).finally(() => signal.removeEventListener('abort', off));
        })
      : await answer;
    return new Response(r.status === 204 || r.status === 304 ? null : r.body, { status: r.status, headers: r.headers });
  };
}

// ---------------------------------------------------------------- the engine page's side, between the engine and the app
let can = false;
const waiting = new Map<number, { ok: (a: NetAnswer) => void; fail: (e: Error) => void }>();
let tellApp: (m: object) => void = () => {};

/** How the page reaches the app (engine.ts `tell`). */
export const netTo = (tell: (m: object) => void) => void (tellApp = tell);

/** A message from the app about requests it sends: what it can do, or an answer. Answers whether it was one. */
export function heardNet(m: { can?: string[]; net?: number; status?: number; headers?: Record<string, string>; body?: string; error?: string }) {
  if (Array.isArray(m.can)) {
    can = m.can.includes('net');
    return true;
  }
  if (typeof m.net !== 'number') return false;
  const w = waiting.get(m.net);
  if (!w) return true;
  waiting.delete(m.net);
  if (m.error !== undefined || typeof m.status !== 'number') w.fail(new TypeError(m.error ?? 'the app sent no answer'));
  else w.ok({ status: m.status, headers: m.headers ?? {}, body: m.body ? unb64(m.body) : new ArrayBuffer(0) });
  return true;
}

/** Hands a request to the app; fails when this app cannot send one (a version from before it could). */
export function askApp(id: number, a: NetAsk): Promise<NetAnswer> {
  if (!can) return Promise.reject(new Error(`连不上 ${hostOf(a.url)}：这个版本的 MOGA App 还不能访问局域网里的 http 地址，请更新 App`));
  return new Promise((ok, fail) => {
    waiting.set(id, { ok, fail });
    tellApp({ net: id, ...a });
  });
}
export function stopApp(id: number) {
  if (!waiting.delete(id)) return;
  tellApp({ net: id, close: true });
}

/** The engine worker's handlers on the page (engine-host.ts), moving the answer's bytes. */
export const netHandlers = {
  'net.fetch': async (id: number, a: NetAsk) => {
    const r = await askApp(id, a);
    return moving(r, [r.body]);
  },
  'net.close': (id: number) => stopApp(id),
};

function hostOf(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
