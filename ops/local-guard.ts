// Who may call a MOGA server on this computer (`moga serve`, the renderer's stage server). It listens on 127.0.0.1
// only, but any web page the person opens can still send it requests: a page's fetch, form or <img> reaches loopback
// like any other address, and a name the page controls can be pointed at 127.0.0.1 (DNS rebinding). So the server
// sorts each request before it answers it:
//   - a Host that is not a loopback name is refused (a rebound name always carries the page's own host);
//   - a native caller (the desktop Studio, moga-gpu, the CLI, scripts: no Origin, no cross-site fetch metadata), a
//     page served by this computer (an Origin on a loopback host, the browser Studio included) is the person's own
//     and reaches everything;
//   - anything else (another site, or a frame of no origin, "null") reaches only what a stage page reads to draw a
//     frame (the preview's sandboxed frame on the browser Studio, a code layer's frame): never an operation, the event
//     stream, out/ or the Studio itself.
// The browser sends Origin on every cross-origin fetch and on every POST or PUT, and Sec-Fetch-Site on every request,
// so neither can be left out by a page to pass as a native caller. The MCP route keeps its own stricter rule
// (server/http.ts: no Origin at all).
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { SERVE_KEY } from '../core/serve-info.ts';

const LOOPBACK_HOST = /^(?:127\.\d{1,3}\.\d{1,3}\.\d{1,3}|localhost|\[::1\])(?::\d{1,5})?$/i;
const LOOPBACK_ORIGIN = /^https?:\/\/(?:127\.\d{1,3}\.\d{1,3}\.\d{1,3}|localhost|\[::1\])(?::\d{1,5})?$/i;

/** What a stage page fetches from its server (runtime/host.ts, runtime/engine-*.ts, runtime/footage.ts, runtime/sound.ts),
 * which its frame of no origin asks for across origins: GET and HEAD of these. */
const STAGE_READ = [
  // NSH injects this script into the sandboxed stage. Without its message port the Studio never hears hello.
  /^\/browser\.[0-9a-f]{10}\/web-bridge\.js$/,
  /^\/api\/(?:stage|engine-source|baked-stamp|baked-kept|page-folder)$/,
  /^\/(?:reference|footage|sound)$/,
  /^\/(?:media|sites|fonts|runtime|core|baked|engine\/pkg|engine\/library|node_modules\/(?:@fontsource|three|mediabunny))\//,
];
/** What a stage page writes: the engine's baked frames (runtime/engine-bake.ts, engine-page-frames.ts), the stamp of
 * the media it names, and the <Html> pages its frame wants drawn (runtime/engine-serve.ts). */
const STAGE_WRITE: Record<string, RegExp> = {
  PUT: /^\/baked\/(?:engine|pages)\/[^/]+$/,
  POST: /^\/api\/(?:baked-stamp|pages)$/,
};

export type Caller =
  /** a native client or a page on this computer: everything */
  | 'local'
  /** another origin, or none: the stage's reads and writes only */
  | 'stage'
  /** refused before anything runs */
  | 'refused';

/** What a request asks for, read the same way wherever it is asked. Its address begins with a slash (`guarded` refuses
 * others) and is all path: resolved against a base, `//name/…` would be another host, and `//` alone would throw. */
export const urlOf = (req: Pick<IncomingMessage, 'url'>) => new URL('http://x' + (req.url || '/'));

/** The path a request names, past the serve's key and a served project's /p/<id> (server/http.ts withProjects). */
const ownPath = (url: string | undefined) =>
  (url || '/')
    .split('?')[0]!
    .replace(SERVE_KEY, '')
    .replace(/^\/p\/p[0-9a-f]{10}(?=\/|$)/, '') || '/';

/** Whether a request from another origin asks for something a stage page needs; `method` is the one a preflight is for. */
export function stagePath(method: string, url: string | undefined): boolean {
  const p = ownPath(url);
  if (method === 'GET' || method === 'HEAD') return STAGE_READ.some((r) => r.test(p));
  return !!STAGE_WRITE[method]?.test(p);
}

/** Who sent a request, by its Host, Origin and Sec-Fetch-Site. */
export function callerOf(req: IncomingMessage): Caller {
  const host = req.headers.host;
  if (host !== undefined && !LOOPBACK_HOST.test(host)) return 'refused';
  const origin = req.headers.origin;
  if (origin !== undefined) return LOOPBACK_ORIGIN.test(origin) ? 'local' : 'stage';
  // no Origin: a native client, or a page's own navigation, <img>, <video> or <script>, which say where they come from
  return req.headers['sec-fetch-site'] === 'cross-site' ? 'stage' : 'local';
}

/** Whether a request may be answered, and the CORS headers it is answered with. */
export function admit(req: IncomingMessage): { ok: true; headers: Record<string, string> } | { ok: false; why: string } {
  const caller = callerOf(req);
  if (caller === 'refused') return { ok: false, why: 'MOGA answers on 127.0.0.1 and localhost only' };
  const origin = req.headers.origin;
  const preflight = req.method === 'OPTIONS' ? String(req.headers['access-control-request-method'] ?? '').toUpperCase() : '';
  if (caller === 'local')
    return {
      ok: true,
      headers: origin ? { 'access-control-allow-origin': origin, vary: 'origin' } : {},
    };
  // only a frame of no origin draws a stage across origins; another site is never one of MOGA's own pages
  const stageFrame = origin === undefined || origin === 'null';
  if (!stageFrame || !stagePath(preflight || req.method || 'GET', req.url)) return { ok: false, why: 'Not available to other sites' };
  return { ok: true, headers: { 'access-control-allow-origin': '*' } };
}

/** A handler that answers only the callers `admit` lets in, and the preflights for them. */
export function guarded(handler: RequestListener): RequestListener {
  return (req: IncomingMessage, res: ServerResponse) => {
    // a whole address (what a proxy is asked), or `*`: nothing here has one
    if (!req.url?.startsWith('/'))
      return void res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: false, error: 'Ask for a path' }));
    const a = admit(req);
    if (!a.ok) {
      res.writeHead(403, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: false, error: a.why }));
      return;
    }
    for (const [k, v] of Object.entries(a.headers)) res.setHeader(k, v);
    if (req.method === 'OPTIONS') {
      res
        .writeHead(204, {
          'access-control-allow-methods': 'GET, HEAD, POST, PUT',
          'access-control-allow-headers': 'content-type, range',
          'access-control-max-age': '600',
        })
        .end();
      return;
    }
    handler(req, res);
  };
}
