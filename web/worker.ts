// The web version's only server code (DP9): Cloudflare serves the built tab app as static assets, and this Worker
// relays the model providers that do not let a browser call them (no CORS). It is stateless: it keeps nothing, logs
// nothing, and forwards only to the providers listed here, only for pages on its own origin. The person's key passes
// through in the request and is never stored.
// the ones agent/providers.ts marks browser: false
const RELAYS: Record<string, string> = {
  'opencode-go': 'https://opencode.ai/inference/go/v1',
  anthropic: 'https://api.anthropic.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
};
const FORWARD = ['authorization', 'content-type', 'accept', 'x-opencode-session'];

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

type Env = { ASSETS: { fetch(req: Request): Promise<Response> } };
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const u = new URL(req.url);
    if (u.hostname.startsWith('www.')) return Response.redirect(`${u.protocol}//${u.hostname.slice(4)}${u.pathname}${u.search}`, 301);
    if (u.pathname.startsWith('/relay/')) return relay(req);
    return env.ASSETS.fetch(req);
  },
};
