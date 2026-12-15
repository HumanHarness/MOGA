// The engine page's way to MOGA's HTTP surface (/p/<id>/media, /footage, /baked, …) for the stages it opens to bake
// and picture (stage.ts). In a browser tab the service worker forwards those paths to MOGA (sw.ts); a web view of the
// phone app has none (WKWebView gives one only to domains an app binds), so there they went to the network and came
// back 404: a second baked in the app drew without its pictures, videos and fonts. With no service worker in charge
// they are answered here by MOGA directly.

/** The paths MOGA answers on this origin (sw.ts forwards the same). */
export const FORWARD = ['/api/', '/media/', '/sites/', '/fonts/', '/baked/', '/files/', '/library/', '/plugins/', '/reference', '/footage', '/p/', '/project/'];

type Ask = { method: string; url: string; headers: Record<string, string> };
type To = { head(status: number, headers: Record<string, string>): void; chunk(b: Uint8Array): void; end(): void };
let direct: ((r: Ask, to: To, closed: AbortSignal) => void) | null = null;

/** What answers MOGA's paths in this page when no service worker does (engine.ts, once MOGA has started). */
export function answerHere(answer: typeof direct) {
  direct = answer;
}

/** `fetch`, with MOGA's own paths answered by MOGA in this page when no service worker forwards them. */
export function engineFetch(input: string | URL, init?: RequestInit): Promise<Response> {
  const u = new URL(String(input), location.href);
  const answer = direct;
  if (!answer || navigator.serviceWorker?.controller || u.origin !== location.origin || !FORWARD.some((p) => u.pathname.startsWith(p)))
    return fetch(input, init);
  return new Promise<Response>((resolve, reject) => {
    const closed = new AbortController();
    init?.signal?.addEventListener(
      'abort',
      () => {
        closed.abort();
        reject(new DOMException('The operation was aborted.', 'AbortError'));
      },
      { once: true },
    );
    let ctl!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start: (c) => void (ctl = c), cancel: () => closed.abort() });
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    answer(
      { method: init?.method ?? 'GET', url: u.pathname + u.search, headers },
      {
        head: (status, h) => resolve(new Response(status === 204 || status === 304 ? null : stream, { status, headers: h })),
        chunk: (b) => ctl.enqueue(b),
        end: () => {
          try {
            ctl.close();
          } catch {
            /* the reader went away */
          }
        },
      },
      closed.signal,
    );
  });
}
