// The Hub as an OAuth 2.1 authorization server for its signed-in MCP server (mcp-projects.ts,
// docs/decisions/sync.md#remote-mcp): an agent in Claude, ChatGPT or any MCP client signs in as a person, who signs in
// with WorkOS as everywhere else, and gets that person's Hub session as its access token, so every check the Hub makes
// of a signed-in person holds for the agent unchanged.
//
//   GET  /.well-known/oauth-protected-resource[/mcp/projects]   RFC 9728: the resource and who signs in for it
//   GET  /.well-known/oauth-authorization-server                 RFC 8414: the endpoints below
//   POST /oauth/register      RFC 7591 dynamic registration: a client id that is its redirect URIs, signed (nothing kept)
//   GET  /oauth/authorize     the client's request, checked, then WorkOS's sign-in page with the Hub's own PKCE challenge
//   GET  /oauth/callback      WorkOS's code: a session for the person, and a code for the client, sealed and short-lived
//   POST /oauth/token         that code with the client's PKCE verifier: the session token
//
// Nothing is kept per client or per sign-in: a registered client id, the state sent through WorkOS and the code handed
// to the client are each sealed (AES-GCM) or signed (HMAC) with MCP_OAUTH_SECRET. A client may also name itself by an
// https URL whose JSON lists its redirect URIs (Client ID Metadata Documents, MCP 2025-11-25).
import { cors, type Env } from './base.ts';
import type { WorkosUser } from './workos.ts';

/** The signed-in MCP server's path; its protected resource metadata is at /.well-known/oauth-protected-resource<path>. */
export const MCP_PROJECTS = '/mcp/projects';
export const MCP_CHATGPT = '/mcp/chatgpt';
const resources = [MCP_PROJECTS, MCP_CHATGPT];
/** How long a sign-in may take in WorkOS's page, and how long the client's code is good (ms). */
const STATE_MS = 15 * 60_000;
const CODE_MS = 5 * 60_000;
/** A client's metadata document, fetched when it names itself by URL: at most this many bytes. */
const MAX_METADATA = 16 * 1024;

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64u = (b: Uint8Array) =>
  btoa(String.fromCharCode(...b))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const sha256 = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));

const noStore = { 'cache-control': 'no-store', pragma: 'no-cache' };
const out = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json', ...noStore, ...cors } });
/** An OAuth error (RFC 6749 5.2) */
const oauthError = (error: string, description: string, status = 400) => out({ error, error_description: description }, status);
const page = (status: number, text: string) => new Response(text, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...noStore } });

async function keys(secret: string) {
  const raw = await sha256(`moga-oauth:${secret}`);
  return {
    seal: await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']),
    sign: await crypto.subtle.importKey('raw', await sha256(`moga-oauth-sign:${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']),
  };
}

/** Seals a value for `use` until `ms` from now: only this Hub opens it, and only for the same use. */
export async function seal(secret: string, use: string, v: unknown, ms: number): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = enc.encode(JSON.stringify({ u: use, x: Date.now() + ms, v }));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, (await keys(secret)).seal, body));
  return `${b64u(iv)}.${b64u(ct)}`;
}

/** What seal sealed for `use`; null when it is not the Hub's, is for another use, or has run out. */
export async function unseal<T>(secret: string, use: string, s: string): Promise<T | null> {
  try {
    const [iv, ct] = s.split('.');
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(iv!) }, (await keys(secret)).seal, unb64u(ct!));
    const o = JSON.parse(dec.decode(pt)) as { u: string; x: number; v: T };
    return o.u === use && o.x > Date.now() ? o.v : null;
  } catch {
    return null;
  }
}

type Client = { redirect_uris: string[]; client_name?: string };

/** A redirect URI a client may register: https, a loopback address over http (a CLI or desktop app listening on this
 * computer), or an app's own scheme; never one that runs in the page (javascript:, data:) and never with a fragment. */
export function redirectOk(s: string): boolean {
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return false;
  }
  if (u.hash) return false;
  if (u.protocol === 'https:') return true;
  if (u.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  return /^[a-z][a-z0-9+.-]*:$/.test(u.protocol) && !['javascript:', 'data:', 'file:', 'vbscript:', 'blob:', 'about:'].includes(u.protocol);
}

/** Whether a redirect URI asked for is one registered: the same string, or a loopback address on any port (RFC 8252
 * 7.3: a CLI such as Claude Code registers http://localhost/callback and listens on whichever port is free). */
export function sameRedirect(registered: string, asked: string): boolean {
  if (registered === asked) return true;
  try {
    const a = new URL(registered);
    const b = new URL(asked);
    const loop = (u: URL) => u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    return loop(a) && loop(b) && a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search;
  } catch {
    return false;
  }
}

/** A registered client's id: its redirect URIs and name, signed. */
async function clientId(secret: string, c: Client): Promise<string> {
  const body = b64u(enc.encode(JSON.stringify(c)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', (await keys(secret)).sign, enc.encode(body)));
  return `mc_${body}.${b64u(sig)}`;
}

/** The client a client id names: one this Hub registered (signed), or a metadata document at an https URL. */
async function clientOf(secret: string, id: string): Promise<Client | null> {
  if (id.startsWith('mc_')) {
    const [body, sig] = id.slice(3).split('.');
    if (!body || !sig) return null;
    try {
      if (!(await crypto.subtle.verify('HMAC', (await keys(secret)).sign, unb64u(sig), enc.encode(body)))) return null;
      return JSON.parse(dec.decode(unb64u(body))) as Client;
    } catch {
      return null;
    }
  }
  if (!id.startsWith('https://')) return null;
  try {
    // 'manual', not 'error': a Worker's fetch throws on redirect: 'error', which refused every metadata document
    const r = await fetch(id, {
      headers: { accept: 'application/json', 'user-agent': 'MOGA-Hub-OAuth/1.0' },
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    const text = await r.text();
    if (r.status !== 200 || text.length > MAX_METADATA) return null;
    const m = JSON.parse(text) as { client_id?: string; redirect_uris?: unknown; client_name?: unknown };
    // the document names itself: one served for another client id is not this one's
    if (m.client_id !== id || !Array.isArray(m.redirect_uris) || !m.redirect_uris.every((x) => typeof x === 'string' && redirectOk(x))) return null;
    return { redirect_uris: m.redirect_uris as string[], ...(typeof m.client_name === 'string' ? { client_name: m.client_name.slice(0, 100) } : {}) };
  } catch {
    return null;
  }
}

/** What WorkOS's sign-in carries through, sealed in its state. */
type Pending = { client: string; redirect: string; challenge: string; state?: string; resource?: string; scope?: string; verifier: string };
/** What the client's code carries, sealed. */
type Granted = { client: string; redirect: string; challenge: string; token: string; scope?: string };

export const issuerOf = (u: URL) => u.origin;

/** The protected resource's metadata (RFC 9728). */
export const resourceMetadata = (origin: string, path = MCP_PROJECTS) => ({
  resource: `${origin}${path}`,
  authorization_servers: [origin],
  bearer_methods_supported: ['header'],
  scopes_supported: ['projects'],
  resource_name: 'MOGA cloud projects',
  resource_documentation: 'https://trymoga.app/docs/mcp',
});

/** The authorization server's metadata (RFC 8414). */
export const serverMetadata = (origin: string) => ({
  issuer: origin,
  authorization_endpoint: `${origin}/oauth/authorize`,
  token_endpoint: `${origin}/oauth/token`,
  registration_endpoint: `${origin}/oauth/register`,
  response_types_supported: ['code'],
  grant_types_supported: ['authorization_code'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none'],
  scopes_supported: ['projects'],
  client_id_metadata_document_supported: true,
});

/** The 401 an MCP request without a valid token answers: it names where the client learns how to sign in. */
export const challenge = (origin: string, why = 'sign in to MOGA', path = MCP_PROJECTS) =>
  new Response(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32001, message: why } }), {
    status: 401,
    headers: {
      'content-type': 'application/json',
      'www-authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource${path}", scope="projects"`,
      ...cors,
    },
  });

/** Makes a Hub session for a person WorkOS signed in (worker.ts sessionFor). */
export type Mint = (env: Env, user: WorkosUser) => Promise<string | null>;

/** The OAuth routes; null for any other path. */
export async function oauthRoute(req: Request, u: URL, env: Env, mint: Mint): Promise<Response | null> {
  const p = u.pathname;
  if (req.method === 'GET') {
    const prefix = '/.well-known/oauth-protected-resource';
    if (p === prefix) return out(resourceMetadata(u.origin));
    const path = resources.find((r) => p === prefix + r);
    if (path) return out(resourceMetadata(u.origin, path));
  }
  if (req.method === 'GET' && (p === '/.well-known/oauth-authorization-server' || p === '/.well-known/openid-configuration'))
    return out(serverMetadata(u.origin));
  // ChatGPT's directory proves the domain by a token served here as plain text (docs/decisions/sync.md#remote-mcp)
  if (req.method === 'GET' && p === '/.well-known/openai-apps-challenge')
    return env.OPENAI_APPS_CHALLENGE ? page(200, env.OPENAI_APPS_CHALLENGE) : page(404, 'no challenge on this hub');
  if (!p.startsWith('/oauth/')) return null;
  const secret = env.MCP_OAUTH_SECRET;
  if (!secret || !env.WORKOS_CLIENT_ID) return oauthError('temporarily_unavailable', 'signing in agents is not set up on this hub', 503);
  if (p === '/oauth/register' && req.method === 'POST') return register(req, secret);
  if (p === '/oauth/authorize' && req.method === 'GET') return authorize(u, env, secret);
  if (p === '/oauth/callback' && req.method === 'GET') return callback(u, env, secret, mint);
  if (p === '/oauth/token' && req.method === 'POST') return token(req, secret);
  return oauthError('invalid_request', `no ${req.method} ${p}`, 404);
}

async function register(req: Request, secret: string): Promise<Response> {
  const b = (await req.json().catch(() => null)) as { redirect_uris?: unknown; client_name?: unknown; token_endpoint_auth_method?: unknown } | null;
  if (!b || !Array.isArray(b.redirect_uris) || !b.redirect_uris.length || b.redirect_uris.length > 10)
    return oauthError('invalid_redirect_uri', 'redirect_uris: one to ten URIs');
  if (!b.redirect_uris.every((x) => typeof x === 'string' && x.length <= 500 && redirectOk(x)))
    return oauthError('invalid_redirect_uri', 'each redirect URI is https, http on a loopback address, or an app scheme, with no fragment');
  // a public client: PKCE proves who asks, so there is no secret to give
  if (b.token_endpoint_auth_method !== undefined && b.token_endpoint_auth_method !== 'none')
    return oauthError('invalid_client_metadata', 'token_endpoint_auth_method is none: a public client proves itself with PKCE');
  const c: Client = { redirect_uris: b.redirect_uris as string[], ...(typeof b.client_name === 'string' ? { client_name: b.client_name.slice(0, 100) } : {}) };
  return out(
    {
      client_id: await clientId(secret, c),
      client_id_issued_at: Math.floor(Date.now() / 1000),
      ...c,
      grant_types: ['authorization_code'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
    201,
  );
}

const workosBase = (env: Env) => (env.WORKOS_API ?? 'https://api.workos.com').replace(/\/$/, '');

async function authorize(u: URL, env: Env, secret: string): Promise<Response> {
  const q = u.searchParams;
  const id = q.get('client_id') ?? '';
  const client = id ? await clientOf(secret, id) : null;
  // until the redirect URI is known to be the client's, nothing goes back to it (RFC 6749 4.1.2.1)
  if (!client) return page(400, 'This app is not registered with MOGA. Add the MOGA connector again.');
  const redirect = q.get('redirect_uri') ?? (client.redirect_uris.length === 1 ? client.redirect_uris[0]! : '');
  if (!client.redirect_uris.some((r) => sameRedirect(r, redirect))) return page(400, 'This app asked to return to an address it did not register.');
  const back = (error: string, description: string) => {
    const to = new URL(redirect);
    to.searchParams.set('error', error);
    to.searchParams.set('error_description', description);
    if (q.get('state')) to.searchParams.set('state', q.get('state')!);
    to.searchParams.set('iss', issuerOf(u));
    return Response.redirect(to.href, 302);
  };
  if (q.get('response_type') !== 'code') return back('unsupported_response_type', 'response_type is code');
  const challenge = q.get('code_challenge') ?? '';
  if (!/^[\w-]{43,128}$/.test(challenge) || (q.get('code_challenge_method') ?? 'S256') !== 'S256')
    return back('invalid_request', 'a PKCE code_challenge with method S256 is required');
  const resource = q.get('resource') ?? undefined;
  if (resource && !resources.some((path) => resource.replace(/\/$/, '') === u.origin + path)) return back('invalid_target', 'unknown MOGA resource');
  // the Hub's own PKCE pair for WorkOS's leg, its verifier sealed in the state WorkOS sends back
  const verifier = b64u(crypto.getRandomValues(new Uint8Array(32)));
  const pending: Pending = {
    client: id,
    redirect,
    challenge,
    verifier,
    ...(q.get('state') ? { state: q.get('state')! } : {}),
    ...(resource ? { resource } : {}),
    ...(q.get('scope') ? { scope: q.get('scope')! } : {}),
  };
  const to = new URL(`${workosBase(env)}/user_management/authorize`);
  to.search = new URLSearchParams({
    client_id: env.WORKOS_CLIENT_ID!,
    redirect_uri: `${u.origin}/oauth/callback`,
    response_type: 'code',
    provider: 'authkit',
    code_challenge: b64u(await sha256(verifier)),
    code_challenge_method: 'S256',
    state: await seal(secret, 'state', pending, STATE_MS),
  }).toString();
  return new Response(null, { status: 302, headers: { location: to.href, ...noStore } });
}

async function callback(u: URL, env: Env, secret: string, mint: Mint): Promise<Response> {
  const pending = await unseal<Pending>(secret, 'state', u.searchParams.get('state') ?? '');
  if (!pending) return page(400, 'This sign-in ran out or did not start here. Connect MOGA again from your app.');
  const back = (params: Record<string, string>) => {
    const to = new URL(pending.redirect);
    for (const [k, v] of Object.entries(params)) to.searchParams.set(k, v);
    if (pending.state) to.searchParams.set('state', pending.state);
    to.searchParams.set('iss', issuerOf(u));
    return Response.redirect(to.href, 302);
  };
  const code = u.searchParams.get('code');
  if (!code) return back({ error: 'access_denied', error_description: u.searchParams.get('error_description') ?? 'signing in was cancelled' });
  const r = await fetch(`${workosBase(env)}/user_management/authenticate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ grant_type: 'authorization_code', code, code_verifier: pending.verifier, client_id: env.WORKOS_CLIENT_ID }),
  });
  const b = (await r.json().catch(() => ({}))) as { user?: WorkosUser; error_description?: string };
  if (!r.ok || !b.user?.id) return back({ error: 'access_denied', error_description: b.error_description ?? 'signing in did not finish' });
  const token = await mint(env, b.user);
  if (!token) return back({ error: 'server_error', error_description: 'the sign-in brought a user the Hub does not read' });
  const granted: Granted = {
    client: pending.client,
    redirect: pending.redirect,
    challenge: pending.challenge,
    token,
    ...(pending.scope ? { scope: pending.scope } : {}),
  };
  return back({ code: await seal(secret, 'code', granted, CODE_MS) });
}

async function token(req: Request, secret: string): Promise<Response> {
  const type = req.headers.get('content-type') ?? '';
  const raw = await req.text();
  const f: Record<string, string> = type.includes('application/json')
    ? Object.fromEntries(Object.entries((JSON.parse(raw || '{}') as Record<string, unknown>) ?? {}).map(([k, v]) => [k, String(v)]))
    : Object.fromEntries(new URLSearchParams(raw));
  if (f.grant_type !== 'authorization_code') return oauthError('unsupported_grant_type', 'grant_type is authorization_code');
  const g = await unseal<Granted>(secret, 'code', f.code ?? '');
  if (!g) return oauthError('invalid_grant', 'the code is not valid or ran out');
  if (f.client_id && f.client_id !== g.client) return oauthError('invalid_grant', 'the code was given to another client');
  if (f.redirect_uri && f.redirect_uri !== g.redirect) return oauthError('invalid_grant', 'redirect_uri is not the one the code was asked with');
  if (!f.code_verifier || b64u(await sha256(f.code_verifier)) !== g.challenge) return oauthError('invalid_grant', 'code_verifier does not match the challenge');
  return out({ access_token: g.token, token_type: 'Bearer', scope: g.scope ?? 'projects' });
}
