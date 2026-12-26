// Service worker (DP9): the Studio and the stage ask this origin for MOGA's HTTP surface (/api/ops, /api/events,
// /media, …) exactly as they ask `moga serve` on the desktop. The answer comes from MOGA running in the page (serve.ts):
// each request goes to the page over a MessageChannel and its response streams back. The stage page itself is the
// tab's build of runtime/engine-stage.html.
const sw = globalThis as unknown as ServiceWorkerGlobalScope;

sw.addEventListener('install', () => void sw.skipWaiting());
sw.addEventListener('activate', (e: ExtendableEvent) => e.waitUntil(sw.clients.claim()));
// a page loaded past the worker (a hard reload, Shift+F5) has no controller and no activate is coming to claim it: it
// asks (boot.ts), so its requests reach MOGA without a second reload
sw.addEventListener('message', (e: ExtendableMessageEvent) => {
  if (e.data === 'claim') e.waitUntil(sw.clients.claim());
});

// the engine's page, and the page it reads the shipped faces' stylesheets from (runtime/stage-faces.ts), which is asked
// for beside it
const STAGE = /^(?:\/p\/p[0-9a-f]{10})?\/runtime\/(stage|engine-stage)\.html$/;
// the paths MOGA in the page answers (a service worker is one classic script: it imports nothing)
const FORWARD = ['/api/', '/media/', '/sites/', '/fonts/', '/baked/', '/files/', '/library/', '/reference', '/footage', '/sound', '/p/', '/project/'];

// Every top-level page of this site runs MOGA (boot.ts); a request from the stage's frame goes to the page around it.
// Messages wait in the page until MOGA there has started and listens (navigator.serviceWorker.startMessages).
async function backend(from: string): Promise<Client | null> {
  const all = (await sw.clients.matchAll({ type: 'window' })) as WindowClient[];
  // a stage page runs no MOGA: on the phone app it is a web view of its own, top-level, beside the engine page
  const top = all.filter((c) => c.frameType === 'top-level' && !STAGE.test(new URL(c.url).pathname));
  return top.find((c) => c.id === from) ?? top.find((c) => c.focused) ?? top[0] ?? null;
}

async function forward(e: FetchEvent, u: URL): Promise<Response> {
  const page = await backend(e.clientId || e.resultingClientId);
  if (!page) return new Response('MOGA is not running in a page yet', { status: 503 });
  const req = e.request;
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer();
  const headers: Record<string, string> = {};
  req.headers.forEach((v, k) => (headers[k] = v));
  const { port1, port2 } = new MessageChannel();
  return new Promise<Response>((resolve) => {
    let ctl: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({
      start: (c) => void (ctl = c),
      cancel: () => stop(),
    });
    // the page let the answer go (a bake stopped, a still no longer wanted): the engine is told, and what it had already
    // sent on its way is dropped here, not put into a stream that is closed
    let done = false;
    const stop = () => {
      done = true;
      port1.postMessage('close');
    };
    req.signal?.addEventListener('abort', stop);
    port1.onmessage = (m: MessageEvent) => {
      const d = m.data as { head?: [number, Record<string, string>]; chunk?: Uint8Array; end?: true };
      if (d.head) {
        const [status, h] = d.head;
        resolve(new Response(status === 204 || status === 304 ? null : stream, { status, headers: h }));
      } else if (d.chunk) {
        if (!done) ctl.enqueue(d.chunk);
      } else if (d.end) {
        try {
          ctl.close();
        } catch {
          /* already cancelled */
        }
        port1.close();
      }
    };
    page.postMessage({ moga: 'request', method: req.method, url: u.pathname + u.search, headers, body }, [port2, ...(body ? [body] : [])]);
  });
}

sw.addEventListener('fetch', (e: FetchEvent) => {
  const u = new URL(e.request.url);
  if (u.origin !== sw.location.origin) return;
  // as a new answer: Cloudflare redirects /engine-stage.html to /engine-stage, and a page load refuses a redirected answer
  const stage = STAGE.exec(u.pathname);
  if (stage) return e.respondWith(fetch(`/${stage[1]}.html`).then((r) => (r.redirected ? new Response(r.body, r) : r)));
  if (FORWARD.some((p) => u.pathname.startsWith(p))) e.respondWith(forward(e, u));
});
