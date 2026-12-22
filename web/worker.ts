// The web version's only server code (DP9): Cloudflare serves the built tab app as static assets, and this Worker
// relays the model providers that do not let a browser call them (no CORS) and opens websites taken as references on
// Cloudflare's browsers. It is stateless: it keeps nothing, logs
// nothing, and forwards only to the providers listed here, only for pages on its own origin. The person's key passes
// through in the request and is never stored.
import puppeteer, { type BrowserWorker } from '@cloudflare/puppeteer';
import { hideConsent, readSiteStyle } from '../ops/site-style.ts';

// the ones agent/providers.ts marks browser: false
export const RELAYS: Record<string, string> = {
  'opencode-go': 'https://opencode.ai/inference/go/v1',
  anthropic: 'https://api.anthropic.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
  xai: 'https://api.x.ai/v1',
  groq: 'https://api.groq.com/openai/v1',
  mistral: 'https://api.mistral.ai/v1',
  moonshot: 'https://api.moonshot.cn/v1',
  zhipu: 'https://open.bigmodel.cn/api/paas/v4',
  qwen: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  siliconflow: 'https://api.siliconflow.cn/v1',
  volcengine: 'https://ark.cn-beijing.volces.com/api/v3',
  // the host: it chats at /openai/v1 and lists its models at /v1 (agent/providers.ts relayPath, listAlso)
  modelarts: 'https://api.modelarts-maas.com',
  together: 'https://api.together.xyz/v1',
  fireworks: 'https://api.fireworks.ai/inference/v1',
};
// Anthropic's model list takes its key as x-api-key, with its version
const FORWARD = ['authorization', 'content-type', 'accept', 'x-opencode-session', 'x-api-key', 'anthropic-version'];

export async function relay(req: Request): Promise<Response> {
  const u = new URL(req.url);
  const m = /^\/relay\/([a-z0-9-]+)(\/.*)?$/.exec(u.pathname);
  const upstream = m && RELAYS[m[1]];
  if (!upstream) return new Response('unknown relay', { status: 404 });
  if (req.method !== 'POST' && req.method !== 'GET') return new Response('method not allowed', { status: 405 });
  // only the tab app on this origin may use it, not any site on the web
  const origin = req.headers.get('origin');
  if (origin && origin !== u.origin) return new Response('cross-origin use is not allowed', { status: 403 });
  const headers = new Headers({ 'user-agent': 'moga-web/0.1' });
  for (const h of FORWARD) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  const res = await fetch(upstream + (m![2] ?? '') + u.search, {
    method: req.method,
    headers,
    body: req.method === 'POST' ? await req.arrayBuffer() : undefined,
  });
  const out = new Headers();
  for (const h of ['content-type', 'cache-control']) {
    const v = res.headers.get(h);
    if (v) out.set(h, v);
  }
  return new Response(res.body, { status: res.status, headers: out });
}

/**
 * A website taken as a reference for a promo's look (add_site), opened on Cloudflare's own browsers (Browser
 * Rendering), since a tab cannot open another site: its first screen in light and dark, the whole page, its title and
 * the design values it uses (ops/site-style.ts, the same reading as the desktop's). The pictures come back as base64;
 * the tab keeps them in the project.
 */
export async function capture(req: Request, browser: BrowserWorker): Promise<Response> {
  const u = new URL(req.url);
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 });
  const origin = req.headers.get('origin');
  if (origin && origin !== u.origin) return new Response('cross-origin use is not allowed', { status: 403 });
  const { url } = (await req.json().catch(() => ({}))) as { url?: string };
  let target: URL;
  try {
    target = new URL(url ?? '');
  } catch {
    return Response.json({ error: `not a web address: "${url}"` }, { status: 400 });
  }
  if (target.protocol !== 'https:' && target.protocol !== 'http:') return Response.json({ error: 'only http and https sites' }, { status: 400 });
  const b = await puppeteer.launch(browser);
  try {
    const shots: Record<string, string> = {};
    let title = '';
    let style: unknown = null;
    for (const theme of ['light', 'dark'] as const) {
      const p = await b.newPage();
      await p.setViewport({ width: 1440, height: 900 });
      await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
      await p.goto(target.href, { waitUntil: 'networkidle2', timeout: 45_000 });
      await new Promise((r) => setTimeout(r, 800));
      await p.evaluate(hideConsent);
      shots[theme] = (await p.screenshot({ encoding: 'base64' })) as string;
      if (theme === 'light') {
        shots.full = (await p.screenshot({ encoding: 'base64', fullPage: true })) as string;
        title = await p.title();
        style = await p.evaluate(readSiteStyle);
      }
      await p.close();
    }
    return Response.json({ url: target.href, title, style, shots });
  } catch (e) {
    return Response.json({ error: `could not open ${target.href}: ${(e as Error).message}` }, { status: 502 });
  } finally {
    await b.close();
  }
}

/**
 * The pages the Studio puts in frames or web views of its own: the stage (runtime/stage.html, in the Studio's sandboxed
 * web views and the tab's render frames), the engine's stage (runtime/engine-stage.html, the web Studio's preview) and
 * the phone app's engine page. Cloudflare's Web Analytics adds its beacon to
 * every HTML page it serves; in these it counted each frame as a visit and, from a sandboxed frame (origin null),
 * failed its report on CORS. `no-transform` tells Cloudflare to leave the page as it is; the Studio's own page keeps
 * the beacon.
 */
export const UNMEASURED = /^\/(stage|engine-stage|engine)(\.html)?$/;
export async function page(req: Request, assets: Env['ASSETS'], env?: Pick<Env, 'MOGA_ENV' | 'MOGA_DEPLOY_SHA'>): Promise<Response> {
  const res = await assets.fetch(req);
  // A file this version does not have. For some seconds after a deploy, the page and its scripts can be answered by
  // different versions (the new one is still reaching every Cloudflare machine): a page names a /assets/ file the
  // version answering does not have. _headers marks every /assets/ answer immutable for a year, this one too, and the
  // browser would then keep the miss and fail every retry. A miss is never kept: the loading tile's retry
  // (src/boot-tile.ts) asks again.
  if (res.status === 404) {
    const miss = new Response(res.body, res);
    miss.headers.set('cache-control', 'no-store');
    return miss;
  }
  const unmeasured = UNMEASURED.test(new URL(req.url).pathname) && (res.headers.get('content-type') ?? '').startsWith('text/html');
  const uat = env?.MOGA_ENV === 'uat';
  if (!unmeasured && !uat) return res;
  const out = new Response(res.body, res);
  if (unmeasured) out.headers.set('cache-control', `${res.headers.get('cache-control') || 'public, max-age=0, must-revalidate'}, no-transform`);
  if (uat) {
    out.headers.set('x-robots-tag', 'noindex, nofollow');
    if (env.MOGA_DEPLOY_SHA) out.headers.set('x-moga-deploy-sha', env.MOGA_DEPLOY_SHA);
  }
  return out;
}

/** A public link (/s/<token>, docs/decisions/hub.md#public-shares): the Studio's own page, which opens what the link
 * shows view-only (studio/features/projects.tsx openLinked). Kept out of search engines, as the Hub's answer is. */
export const SHARED = /^\/s\/sh_(?:[A-Za-z0-9]{8,64}\.)?[a-z2-7]{22}\/?$/;
export async function shared(req: Request, assets: Env['ASSETS'], env?: Pick<Env, 'MOGA_ENV' | 'MOGA_DEPLOY_SHA'>): Promise<Response> {
  const res = await page(new Request(new URL('/', req.url), req), assets, env);
  // the page names its scripts relatively (nsh-start.<hash>.js), which under /s/<token>/ would be /s/nsh-start…: 404,
  // "MOGA could not start". A <base> puts every relative address back at the root, where the page itself lives.
  const html = (res.headers.get('content-type') ?? '').startsWith('text/html');
  const out = new Response(html ? (await res.text()).replace(/<head[^>]*>/i, (h) => `${h}<base href="/">`) : res.body, res);
  if (html) out.headers.delete('content-length');
  if (!out.headers.has('x-robots-tag')) out.headers.set('x-robots-tag', 'noindex');
  return out;
}

/**
 * MOGA's HTTP surface (/api/ops, /api/events, under /p/<id> too) is answered in the tab by its service worker (sw.ts),
 * never here. A request that reaches the Worker came from a page the service worker does not control (a hard reload,
 * a browser without service workers, an update between two workers), so it is answered here at once, without a look in
 * the assets. Builds before #828 reported each failed `track` through `track` again: on 2026-12-08 that looped at
 * ~7M requests an hour from tabs left open. `track` is answered as done, so such a tab stops at its first report;
 * anything else says MOGA is not running in this tab, as JSON op() reads, never cached.
 */
export const API = /^(?:\/p\/[^/]+)?\/api\//;
export const HOLD_MS = 15 * 60_000;
export const HOLD_PING_MS = 20_000;
const EVENTS = /^(?:\/p\/[^/]+)?\/api\/events\/?$/;
const TRACK = /^(?:\/p\/[^/]+)?\/api\/ops\/track\/?$/;
export function api(req: Request): Response {
  const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' };
  const p = new URL(req.url).pathname;
  if (TRACK.test(p)) return new Response('{"ok":true,"result":null}', { headers });
  // the event stream is held open with nothing in it: builds before #838 asked again a second after any answer that
  // ended (a 503 included), ~3,600 requests an hour per tab; one that stays open is one request for as long as it lasts
  if (EVENTS.test(p)) {
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const w = writable.getWriter();
    const line = (t: string) => w.write(new TextEncoder().encode(`: ${t}\n\n`));
    // a comment now and every HOLD_PING_MS: a stream nobody writes to is closed as soon as the Worker has nothing left
    // to do, and the old tab asks again a second later. After HOLD_MS it ends, so a tab left open asks a few times an hour.
    void (async () => {
      try {
        await line('MOGA is not running in this tab: reload the page');
        for (let t = 0; t < HOLD_MS; t += HOLD_PING_MS) {
          await new Promise((ok) => setTimeout(ok, HOLD_PING_MS));
          await line('ping');
        }
        await w.close();
      } catch {
        /* the tab went away */
      }
    })();
    return new Response(readable, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' } });
  }
  return new Response(JSON.stringify({ ok: false, error: 'MOGA is not running in this tab: reload the page' }), { status: 503, headers });
}

/** What a request to this Worker was for, counted to see what the web app costs (scripts/infra-cost.ts --surfaces): a
 * relay names its provider (an agent's model calls from the tab), never a key or a path past it. */
export function routeOf(pathname: string): string {
  const relayed = /^\/relay\/([a-z0-9-]+)/.exec(pathname);
  if (relayed) return `relay:${RELAYS[relayed[1]!] ? relayed[1] : 'unknown'}`;
  if (pathname === '/capture') return 'capture';
  // an operation by its name (MOGA's own words, never the project's): what a tab without its service worker keeps asking
  const api = /^(?:\/p\/[^/]+)?\/api\/(ops\/)?([a-z_]{1,40})/.exec(pathname);
  if (api) return api[1] ? `api:${api[2]}` : `api:/${api[2]}`;
  if (API.test(pathname)) return 'api';
  if (SHARED.test(pathname)) return 'shared';
  if (UNMEASURED.test(pathname)) return 'stage';
  return 'page';
}

/** The kind of device, from its user agent: enough to tell the phone app, an iPad and a desktop browser apart. */
export function deviceOf(req: Request): string {
  const ua = req.headers.get('user-agent') ?? '';
  if (/iPad/.test(ua)) return 'ipad';
  if (/iPhone/.test(ua)) return 'iphone';
  if (/Android/.test(ua)) return 'android';
  if (/Macintosh/.test(ua)) return /Version\/[\d.]+ Safari/.test(ua) ? 'mac-safari' : 'mac';
  if (/Windows/.test(ua)) return 'windows';
  return ua ? 'other' : 'none';
}

type Env = {
  ASSETS: { fetch(req: Request): Promise<Response> };
  /** Workers Analytics Engine: one data point per request (routeOf) */
  USAGE?: { writeDataPoint(p: { blobs: string[]; doubles: number[]; indexes: string[] }): void };
  BROWSER: BrowserWorker;
  MOGA_ENV?: string;
  MOGA_DEPLOY_SHA?: string;
};
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const res = await answer(req, env);
    try {
      const route = routeOf(new URL(req.url).pathname);
      env.USAGE?.writeDataPoint({
        blobs: ['web-app', route, `${Math.floor(res.status / 100)}xx`, req.method, deviceOf(req)],
        doubles: [0],
        indexes: ['web-app'],
      });
    } catch {
      /* counting never fails a request */
    }
    return res;
  },
};

async function answer(req: Request, env: Env): Promise<Response> {
  const u = new URL(req.url);
  if (u.hostname.startsWith('www.')) return Response.redirect(`${u.protocol}//${u.hostname.slice(4)}${u.pathname}${u.search}`, 301);
  if (u.pathname.startsWith('/relay/')) return relay(req);
  if (u.pathname === '/capture') return capture(req, env.BROWSER);
  if (API.test(u.pathname)) return api(req);
  if (SHARED.test(u.pathname)) return shared(req, env.ASSETS, env);
  return page(req, env.ASSETS, env);
}
