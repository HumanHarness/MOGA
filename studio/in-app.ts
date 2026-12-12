// MOGA inside the phone app (DP9's engine page, web/src/engine.ts): on iOS and Android there is no `moga serve` to talk
// to, so MOGA runs in a web view the app keeps out of sight (features/in-app-view.tsx) and the Studio's requests go to
// it as messages instead of over HTTP. Everything that asks the server with `fetch` (operations, the event stream)
// works unchanged: a request to IN_APP_ORIGIN is answered by that page, streamed back in pieces. The other way, the
// page asks the app to send what its web view refuses: a model on the local network at a plain-http address
// (web/src/app-net.ts), which the app's own fetch reaches.
import { platform, signal, Storage } from 'nsh';
import { note } from './log';

/** The address the Studio's server is while MOGA runs in the app: requests to it never reach the network. */
export const IN_APP_ORIGIN = 'http://moga.app';
/** The engine page the web view loads (the web version's build carries it). */
export const DEFAULT_ENGINE_PAGE = 'https://app.trymoga.app/engine.html';

/** Where the engine page is: set on a phone, or by Storage `moga.engine-page` (tests, a local build). Empty: not used. */
export const enginePage = signal(platform.os === 'ios' || platform.os === 'android' ? DEFAULT_ENGINE_PAGE : '');
/** Known once Storage has been read, so the first request waits for it. */
const read = Storage.getItem('moga.engine-page').then((v) => {
  if (v) enginePage.set(v);
});
export const inApp = () => !!enginePage();

type Pending = { head: (status: number, headers: Record<string, string>) => void; chunk: (b: Uint8Array) => void; end: () => void };
const pending = new Map<number, Pending>();
let next = 1;
let send: ((s: string) => void) | null = null;
const waiting: string[] = [];
let readyNow: () => void = () => {};
let failNow: (e: Error) => void = () => {};
/** Resolves once the page has started MOGA; fails when it could not (the page did not load, or MOGA did not start). */
export const engineReady = new Promise<void>((ok, fail) => ((readyNow = ok), (failNow = fail)));
engineReady.catch(() => {});
export const engineFailed = signal('');
/** MOGA in the app will not answer: why, for the lock and the log. */
export function failEngine(why: string) {
  engineFailed.set(why);
  failNow(new Error(why));
}

/** The web view's way in, once it is mounted; messages sent before then wait for it. */
export function connect(post: (s: string) => void) {
  send = post;
  for (const s of waiting.splice(0)) post(s);
}
const post = (m: object) => {
  const s = JSON.stringify(m);
  if (send) send(s);
  else waiting.push(s);
};

const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

/** A message from the page (the web view's onMessage). */
export function heard(data: string) {
  let m: {
    id?: number;
    head?: [number, Record<string, string>];
    chunk?: string;
    end?: true;
    ready?: true;
    failed?: string;
    ms?: number;
    serviceWorker?: boolean;
    worker?: boolean;
    net?: number;
  };
  try {
    m = JSON.parse(data);
  } catch {
    return;
  }
  if (m.ready) {
    // what the app sends for the page (app-net.ts), told each time the page has started (a reload forgets it)
    post({ can: ['net'] });
    note('info', 'studio.in_app.ready', { data: { ms: m.ms ?? null, serviceWorker: m.serviceWorker ?? null, worker: m.worker ?? null } });
    return readyNow();
  }
  if (m.failed) return failEngine(m.failed);
  if (typeof m.net === 'number') return void sendFor(m as NetAsk);
  const p = m.id === undefined ? undefined : pending.get(m.id);
  if (!p) return;
  if (m.head) p.head(m.head[0], m.head[1]);
  else if (m.chunk) p.chunk(unb64(m.chunk));
  else if (m.end) {
    pending.delete(m.id!);
    p.end();
  }
}

type NetAsk = { net: number; method?: string; url?: string; headers?: Record<string, string>; body?: string; close?: true };
const sending = new Map<number, AbortController>();
/** A request the page asks the app to send (web/src/app-net.ts): a plain-http address, which its https web view
 * refuses, sent by the app's own fetch with the whole answer handed back. Only http, and never MOGA in the app itself. */
async function sendFor(a: NetAsk) {
  if (a.close) return sending.get(a.net)?.abort();
  const url = a.url ?? '';
  if (!url.startsWith('http:') || url.startsWith(IN_APP_ORIGIN)) return post({ net: a.net, error: `the app sends only plain-http addresses, not ${url}` });
  const stop = new AbortController();
  sending.set(a.net, stop);
  try {
    const r = await fetch(url, { method: a.method ?? 'GET', headers: a.headers, body: a.body ? unb64(a.body) : undefined, signal: stop.signal });
    const headers: Record<string, string> = {};
    r.headers.forEach((v, k) => (headers[k] = v));
    const body = new Uint8Array(await r.arrayBuffer());
    post({ net: a.net, status: r.status, headers, body: b64(body) });
  } catch (e) {
    if (stop.signal.aborted) return;
    const error = (e as Error).message || String(e);
    note('warn', 'studio.in_app.net_failed', { data: { host: hostOf(url), error } });
    post({ net: a.net, error });
  } finally {
    sending.delete(a.net);
  }
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
};

/** `fetch`, answered by MOGA in the app for IN_APP_ORIGIN and by the network for anything else. */
export function inAppFetch(network: typeof fetch): typeof fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(IN_APP_ORIGIN)) return network(input, init);
    await read;
    await engineReady;
    const id = next++;
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    const raw = init?.body;
    const body =
      raw == null
        ? undefined
        : typeof raw === 'string'
          ? b64(new TextEncoder().encode(raw))
          : raw instanceof Uint8Array
            ? b64(raw)
            : b64(new Uint8Array(await new Response(raw).arrayBuffer()));
    const aborted = () => new DOMException('The operation was aborted.', 'AbortError');
    if (init?.signal?.aborted) throw aborted();
    return new Promise<Response>((resolve, reject) => {
      let ctl!: ReadableStreamDefaultController<Uint8Array>;
      const stream = new ReadableStream<Uint8Array>({
        start: (c) => void (ctl = c),
        cancel: () => {
          pending.delete(id);
          post({ id, close: true });
        },
      });
      // stopped, the call ends as a fetch's does (an AbortError, before or after the answer began): left waiting, a
      // background bake the Studio stopped held every later one behind it
      init?.signal?.addEventListener(
        'abort',
        () => {
          if (!pending.delete(id)) return;
          post({ id, close: true });
          reject(aborted());
          try {
            ctl.error(aborted());
          } catch {
            /* the stream was done */
          }
        },
        { once: true },
      );
      pending.set(id, {
        head: (status, h) => resolve(new Response(status === 204 || status === 304 ? null : stream, { status, headers: h })),
        chunk: (b) => ctl.enqueue(b),
        end: () => {
          try {
            ctl.close();
          } catch {
            /* the reader went away */
          }
        },
      });
      post({ id, method: init?.method ?? 'GET', url: url.slice(IN_APP_ORIGIN.length) || '/', headers, body });
    });
  };
}

/** A picture's address the system's image view can load. A file of MOGA in the app (IN_APP_ORIGIN) never reaches the
 * network, so it is fetched through the page once and handed over as a data URL; '' until it has come. Others as given.
 * Reactive: read it where the picture is drawn. */
export function viewable(url: string | undefined): string {
  if (!url || !url.startsWith(IN_APP_ORIGIN)) return url ?? '';
  let got = pictures.get(url);
  if (!got) {
    got = signal<string>('');
    pictures.set(url, got);
    const keep = got;
    void fetch(url)
      .then(async (r) => {
        if (!r.ok) return;
        const type = r.headers.get('content-type') ?? 'application/octet-stream';
        keep.set(`data:${type};base64,${b64(new Uint8Array(await r.arrayBuffer()))}`);
      })
      .catch(() => pictures.delete(url));
  }
  return got() ?? '';
}
const pictures = new Map<string, ReturnType<typeof signal<string>>>();

/** The stage page of MOGA in the app, for a project's base (`${IN_APP_ORIGIN}/p/<id>`): the engine page's site's own
 * build of it, asked to ask the app (`ask=app`, runtime/footage.ts) for what it reads, as the web version's preview does.
 * A web view of the app has no service worker (WKWebView gives one only to domains the app binds, which NSH does not),
 * so the stage cannot reach the engine page itself: the Studio hands it the document and the media, and answers its
 * asks for baked seconds. '' when not in the app. */
export function inAppStage(base: string): string {
  if (!inApp() || !base.startsWith(IN_APP_ORIGIN)) return '';
  return `${new URL(enginePage()).origin}/stage?ask=app`;
}
