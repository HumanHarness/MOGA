// The beta (FR13): the app MOGA ships opens only for people who were invited. A person redeems an invite code with their
// email once; trymoga.app answers with a signed pass, which is kept in the MOGA home (beta.json) beside the key that
// signed it, so the app, the command line and agents' tool servers all see the same answer. The pass is checked here
// without the network until it expires, and traded for a fresh one when it is older than REFRESH_MS, which is where a
// revoked member is turned away. People without a code join the waitlist from here too, through the same robot check
// the website uses (ALTCHA, solved on this computer).
//
// Whether a build asks at all is the Studio's business (studio/features/beta.tsx): the released app and the web
// version at app.trymoga.app do, a build from source does not. These operations work everywhere.
import fs from 'node:fs';
import path from 'node:path';
import { solveChallenge } from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/web/pbkdf2';
import { home } from './projects.ts';

const env = () => (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
/** Where the beta answers: trymoga.app, or MOGA_BETA_URL (a local copy of the site while testing). */
export const betaServer = () => (env().MOGA_BETA_URL ?? 'https://trymoga.app').replace(/\/$/, '');
/** A pass is traded for a fresh one when it is older than this, so a revoked member is locked out within hours. */
export const REFRESH_MS = 6 * 60 * 60 * 1000;

type Saved = { token: string; key: string; checked: number };
type Pass = { v: 1; m: string; email: string; name: string; iat: number; exp: number };
export type BetaStatus = {
  /** A valid pass is kept on this computer. */
  unlocked: boolean;
  member?: { email: string; name: string };
  /** When the pass runs out without the network (ms). */
  expiresAt?: number;
  /** Why it is locked: no pass yet, the member was revoked, or the pass ran out while offline. */
  reason?: 'none' | 'revoked' | 'expired';
  server: string;
};

const file = () => path.join(home(), 'beta.json');
function load(): Saved | null {
  try {
    return JSON.parse(fs.readFileSync(file(), 'utf8')) as Saved;
  } catch {
    return null;
  }
}
function save(s: Saved | null) {
  if (!s) return fs.rmSync(file(), { force: true });
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(s, null, 2));
}

const bytes = (b64: string) =>
  Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4)), (c) => c.charCodeAt(0));

/** The pass inside a token when the key signed it (expired or not), otherwise null. */
export async function readPass(key: string, token: string): Promise<Pass | null> {
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra !== undefined) return null;
  try {
    const pub = await crypto.subtle.importKey('raw', bytes(key), { name: 'Ed25519' }, false, ['verify']);
    if (!(await crypto.subtle.verify({ name: 'Ed25519' }, pub, bytes(sig), new TextEncoder().encode(body)))) return null;
    const pass = JSON.parse(new TextDecoder().decode(bytes(body))) as Pass;
    return pass?.v === 1 && typeof pass.exp === 'number' ? pass : null;
  } catch {
    return null;
  }
}

/** A refusal from trymoga.app, by its code (need_profile, used_code, invalid_code, expired_code, revoked, captcha, …). */
export class BetaError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

async function call<T>(method: 'GET' | 'POST', route: string, body?: object, token?: string): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${betaServer()}${route}`, {
      method,
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new BetaError('offline');
  }
  const out = (await r.json().catch(() => ({}))) as T & { error?: string; field?: string };
  if (!r.ok) throw new BetaError(out.error === 'invalid' && out.field ? `invalid_${out.field}` : (out.error ?? `http_${r.status}`));
  return out;
}

type Answer = { token: string; expiresAt: number; member: { email: string; name: string } };
/** The key the beta signs with, asked once and kept with the pass. */
const signingKey = async () => (await call<{ publicKey: string }>('GET', '/api/beta/key')).publicKey;

/** Keeps a pass trymoga.app just gave, after checking it was signed by the beta's key. */
async function keep(a: Answer, key?: string): Promise<BetaStatus> {
  const k = key ?? (await signingKey());
  if (!(await readPass(k, a.token))) throw new BetaError('bad_pass');
  save({ token: a.token, key: k, checked: Date.now() });
  return { unlocked: true, member: a.member, expiresAt: a.expiresAt, server: betaServer() };
}

/**
 * Whether this computer may use the beta. A kept pass is checked offline; one older than REFRESH_MS is traded in
 * first, and a refusal (the member was revoked) removes it. Without the network the pass holds until it expires.
 */
export async function betaStatus(appVersion?: string): Promise<BetaStatus> {
  const s = load();
  const pass = s ? await readPass(s.key, s.token) : null;
  if (!s || !pass) return { unlocked: false, reason: 'none', server: betaServer() };
  if (Date.now() - s.checked > REFRESH_MS || pass.exp * 1000 < Date.now()) {
    try {
      return await keep(await call<Answer>('POST', '/api/beta/refresh', { token: s.token, ...(appVersion ? { appVersion } : {}) }), s.key);
    } catch (e) {
      const code = (e as BetaError).code;
      if (code === 'revoked' || code === 'bad_pass') {
        save(null);
        return { unlocked: false, reason: 'revoked', server: betaServer() };
      }
      // offline, or trymoga.app is down: the pass holds until it runs out
    }
  }
  if (pass.exp * 1000 < Date.now()) return { unlocked: false, reason: 'expired', member: { email: pass.email, name: pass.name }, server: betaServer() };
  return { unlocked: true, member: { email: pass.email, name: pass.name }, expiresAt: pass.exp * 1000, server: betaServer() };
}

/** Unlocks with an invite code and an email. A new member without a waitlist profile is asked for one (need_profile). */
export async function redeem(i: { code: string; email: string; name?: string; about?: string; useCase?: string; appVersion?: string }) {
  return keep(await call<Answer>('POST', '/api/beta/redeem', i));
}

/** Forgets this computer's pass: the app asks for the code again. */
export function signOut(): BetaStatus {
  save(null);
  return { unlocked: false, reason: 'none', server: betaServer() };
}

export type Invite = { code: string; link: string; state: 'available' | 'used'; usedBy: string | null; usedAt: number | null };
/** The member's own invite codes (made up to their quota the first time they look) and who used them. */
export async function invites(): Promise<{ quota: number; codes: Invite[] }> {
  const s = load();
  if (!s) throw new BetaError('locked');
  return call('GET', '/api/beta/invites', undefined, s.token);
}

export type Tag = { id: string; label: string; seed: boolean; count: number };
/** The tags people chose for who they are, most chosen first, with how many chose each. A seeded tag (seed) is named by
 * its id in the reader's language; a new one shows once three people chose it. */
export async function tags(): Promise<{ tags: Tag[] }> {
  return call('GET', '/api/beta/tags');
}

/** The tags most often chosen together with one tag (in the same application), most first: what the form suggests
 * once that tag is chosen. Only tags that show; together is how many applications carry both. */
export async function relatedTags(i: { id: string; limit?: number }): Promise<{ tags: (Tag & { together: number })[] }> {
  return call('GET', `/api/beta/tags/${encodeURIComponent(i.id)}/related?limit=${i.limit ?? 6}`);
}

/** Joins the waitlist: solves the robot check here, then sends the application. */
export async function apply(i: {
  email: string;
  name: string;
  /** Who they are: tag ids from `tags`, or new labels. */
  tags?: string[];
  /** Where they publish (youtube, bilibili, douyin, …). */
  platforms?: string[];
  /** Where `contact` is: x, discord, wechat, telegram, xiaohongshu, line, qq or other. */
  contactType?: string;
  contact?: string;
  about?: string;
  useCase: string;
  links?: string;
  lang?: string;
}) {
  const challenge = await call<{ off?: boolean; parameters?: unknown }>('GET', '/api/beta/challenge');
  let altcha: string | undefined;
  if (!challenge.off) {
    const solution = await solveChallenge({ challenge: challenge as Parameters<typeof solveChallenge>[0]['challenge'], deriveKey });
    if (!solution) throw new BetaError('captcha');
    altcha = btoa(JSON.stringify({ challenge, solution }));
  }
  // web when MOGA runs in the tab (web/), desktop when it runs on the computer
  const source = 'document' in globalThis ? 'web' : 'desktop';
  await call('POST', '/api/beta/apply', { contact: '', about: '', links: '', lang: 'zh', ...i, source, ...(altcha ? { altcha } : {}) });
  return { ok: true as const, email: i.email };
}
