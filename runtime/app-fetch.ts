// What the web version's preview asks its app for: the preview is a frame with no origin of its own (NSH's web view),
// which the tab's service worker never sees, so a file it would fetch (a baked second, its index) is fetched by the app
// from its own server and sent back as a string, the only thing that frame and the app pass (runtime/host.ts "fetch",
// studio/features/preview-stage.ts). A page that can fetch for itself never asks.

/** How long an answer may take before the ask ends as a 504. */
const WAIT_MS = 20_000;
let send: ((m: { type: 'fetch'; id: number; url: string; range?: string }) => void) | null = null;
const waiting = new Map<number, (r: Response) => void>();
let seq = 0;

/** Where asks go (the host's reply to the app), or null where the page fetches for itself. */
export function askVia(to: typeof send) {
  send = to;
}
export const canAsk = () => !!send;

/** `url` (relative to the stage page, as ../baked/…) fetched by the app; a range header is passed on. */
export function askApp(url: string, init?: { headers?: Record<string, string> }): Promise<Response> {
  if (!send) return Promise.reject(new Error('no app to ask'));
  const id = ++seq;
  return new Promise((ok) => {
    waiting.set(id, ok);
    setTimeout(() => answered({ id, status: 504 }), WAIT_MS);
    send!({ type: 'fetch', id, url: url.replace(/^\.\.\//, ''), ...(init?.headers?.range ? { range: init.headers.range } : {}) });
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
