// What the web version's preview asks its app for: the preview is a frame with no origin of its own (NSH's web view),
// which the tab's service worker never sees, so a file it would fetch (a baked second, its index) is fetched by the app
// from its own server and sent back as a string, the only thing that frame and the app pass (runtime/engine-stage.ts "fetch",
// studio/features/preview-stage.ts). A page that can fetch for itself never asks.

/** Whether the page can ask a server for project files. The web version's preview is a sandboxed frame of no origin
 * (NSH's web view), which the tab's service worker never sees: its clips come inlined as data: URLs, and anything it
 * asks the site for (/footage, /baked/) is a 404 the browser also blocks across origins, an error in the console each
 * time it asks. Such a page asks for none of it. A frame of no origin whose base is a stage server (NSH's web target
 * on `moga serve`) can ask it all the same: it says so by fetching its document itself. The
 * phone app's stage (`?ask=app`, studio/in-app.ts) has an origin but no way to its engine: it asks the app too. */
let reached = globalThis.origin !== 'null' && new URLSearchParams(globalThis.location?.search).get('ask') !== 'app';
export const served = () => reached;
/** The page fetched its document from its server, so it asks that server for files too. */
export function reachedServer() {
  reached = true;
}

/** How long an answer may take before the ask ends as a 504. */
const WAIT_MS = 20_000;
type FileAsk = { type: 'fetch'; id: number; url: string; range?: string };
type BakeAsk = { type: 'keepFrame'; seq: number; id: number; url: string; data: string };
let send: ((m: FileAsk | BakeAsk) => void) | null = null;
const waiting = new Map<number, (r: Response) => void>();
// a page's asks are numbered from a start of its own: the frame loads again while reads are out, and an answer to the
// page before never carries a number this one waits for (formal/stage-asks)
let seq = Math.floor(Math.random() * 2 ** 48);

/** Where asks go (the host's reply to the app), or null where the page fetches for itself. */
export function askVia(to: typeof send) {
  send = to;
}
export const canAsk = () => !!send;

/** `url` (relative to the stage page, as ../baked/…) fetched by the app; a range header is passed on. */
export function askApp(url: string, init?: { headers?: Record<string, string> }): Promise<Response> {
  if (!send) return Promise.reject(new Error('no app to ask'));
  return request({ type: 'fetch', id: ++seq, url: url.replace(/^\.\.\//, ''), ...(init?.headers?.range ? { range: init.headers.range } : {}) });
}

/** The only write from an opaque preview is a regenerable frame. Keep it distinct
 * from file reads so an old host can never acknowledge a PUT with a GET. */
export function keepFrame(url: string, bytes: Uint8Array, load: number): Promise<Response> {
  if (bytes.byteLength > 64 * 1024 * 1024 || !/^baked\/(engine|pages)\/[a-f0-9]{32}\.rgba\.z$/.test(url))
    return Promise.resolve(new Response(null, { status: 403 }));
  let data = '';
  for (let i = 0; i < bytes.length; i += 24576) data += btoa(String.fromCharCode(...bytes.subarray(i, i + 24576)));
  return request({ type: 'keepFrame', id: ++seq, url, data, seq: load });
}

/** A request of the page's own, sent through the app. Reads go as they are. The only write is a baked frame of `load`,
 * the project load on screen (undefined while loading and for a market package). Anything else is refused here: sent
 * on as a read, it could come back as a success. */
export function viaApp(url: string, method: string, load: number | undefined, init?: { headers?: HeadersInit; body?: unknown }): Promise<Response> {
  if (method === 'GET') {
    const range = new Headers(init?.headers).get('range');
    return askApp(url, range ? { headers: { range } } : undefined);
  }
  if (method === 'PUT' && init?.body instanceof Uint8Array && load !== undefined) return keepFrame(url, init.body, load);
  return Promise.resolve(new Response(null, { status: 403 }));
}

function request(message: FileAsk | BakeAsk): Promise<Response> {
  const { id } = message;
  return new Promise((ok, reject) => {
    if (!send) return reject(new Error('no app to ask'));
    const timer = setTimeout(() => answered({ id, status: 504 }), WAIT_MS);
    waiting.set(id, (r) => {
      clearTimeout(timer);
      ok(r);
    });
    try {
      send(message);
    } catch (error) {
      waiting.delete(id);
      clearTimeout(timer);
      reject(error);
    }
  });
}

/** The app's answer: its status, the headers a range read needs (content-range, content-type), and the bytes as
 * base64. A reader that asks a range (mediabunny's UrlSource, the engine page's clips) learns the file's size from
 * content-range. */
export function answered(m: { id: number; status: number; data?: string; headers?: Record<string, string> }) {
  const ok = waiting.get(m.id);
  if (!ok) return;
  waiting.delete(m.id);
  const body = m.data ? Uint8Array.from(atob(m.data), (c) => c.charCodeAt(0)) : null;
  ok(new Response(body, { status: m.status, ...(m.headers ? { headers: m.headers } : {}) }));
}
