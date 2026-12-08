// Marketplace creators (docs/decisions/hub.md#creators). Anyone signed in publishes to their private space; only a
// creator may ask MOGA to list a package on the Marketplace (review.ts). A person becomes a creator with an invite code
// from trymoga.app (the beta's codes, worker/beta in moga-site): MOGA redeems the code with an email there, or takes the
// pass this computer already keeps, and shows the Hub the pass trymoga.app signed. The Hub checks the signature with the
// beta's public key and keeps the member the pass names on the account, one account per member, so one invite makes
// one creator. MOGA itself, staff and trusted publishers are creators already; staff can also make anyone one by hand.
//
//   POST /v1/me/creator { pass }   become a creator with a pass from trymoga.app          (signed in)
import { fail, json, now, type Env, type Who } from './base.ts';
import { profileOf, setFlags } from './people.ts';

/** Why a request to list a package is refused: the words a client shows, with the operation that fixes it. */
export const NOT_CREATOR =
  'only a Marketplace creator asks for a package to be listed: redeem an invite code from trymoga.app first (hub_creator); your packages stay in your private space meanwhile';

type Pass = {
  v: 1;
  m: string;
  email: string;
  name: string;
  iat: number;
  exp: number;
};

const bytes = (b64: string) => {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
};

let asked: { url: string; key: string } | undefined;
/** The beta's public key: BETA_PUBLIC_KEY, else asked of trymoga.app once per isolate. */
async function betaKey(env: Env): Promise<string | null> {
  if (env.BETA_PUBLIC_KEY) return env.BETA_PUBLIC_KEY.trim();
  const url = (env.BETA_URL ?? 'https://trymoga.app').replace(/\/$/, '');
  if (asked?.url === url) return asked.key;
  const r = await fetch(`${url}/api/beta/key`).catch(() => null);
  const key = r?.ok ? ((await r.json().catch(() => ({}))) as { publicKey?: string }).publicKey : undefined;
  if (!key) return null;
  asked = { url, key };
  return key;
}

/** The pass inside a token when the beta's key signed it (expired or not), otherwise null. */
export async function readPass(key: string, token: string): Promise<Pass | null> {
  const [body, sig, extra] = token.split('.');
  if (!body || !sig || extra !== undefined) return null;
  try {
    const pub = await crypto.subtle.importKey('raw', bytes(key), { name: 'Ed25519' }, false, ['verify']);
    if (!(await crypto.subtle.verify({ name: 'Ed25519' }, pub, bytes(sig), new TextEncoder().encode(body)))) return null;
    const pass = JSON.parse(new TextDecoder().decode(bytes(body))) as Pass;
    return pass?.v === 1 && typeof pass.m === 'string' && typeof pass.exp === 'number' ? pass : null;
  } catch {
    return null;
  }
}

/** Whether this person may ask for a package to be listed: MOGA, staff, a trusted publisher or a creator. */
export async function isCreator(env: Env, who: Who): Promise<boolean> {
  if (who.admin || who.staff) return true;
  const r = await env.DB.prepare(`SELECT trusted, creator FROM users WHERE id = ?`).bind(who.id).first<{ trusted: number; creator: string | null }>();
  return !!r?.trusted || !!r?.creator;
}

/** POST /v1/me/creator { pass }: the signed-in person becomes a creator with a fresh pass from trymoga.app. */
export async function becomeCreator(env: Env, req: Request, who: Who): Promise<Response> {
  if (who.admin) return fail(400, 'MOGA is a creator already');
  const b = (await req.json().catch(() => ({}))) as { pass?: unknown };
  if (typeof b.pass !== 'string' || !b.pass || b.pass.length > 4096) return fail(400, 'pass is the token trymoga.app gave for an invite code');
  const key = await betaKey(env);
  if (!key) return fail(503, 'the Hub cannot reach trymoga.app to check the pass; try again later');
  const pass = await readPass(key, b.pass);
  if (!pass) return fail(403, 'trymoga.app did not sign this pass');
  // a pass is fresh for its days (PASS_DAYS on trymoga.app); an old one may belong to a member revoked since
  if (pass.exp * 1000 < Date.now()) return fail(403, 'the pass ran out: redeem the code again, or ask trymoga.app for a fresh pass');
  const had = await env.DB.prepare(`SELECT id FROM users WHERE creator = ?`).bind(pass.m).first<{ id: string }>();
  if (had && had.id !== who.id) return fail(409, 'this invite already made another MOGA Hub account a creator');
  if (!(await profileOf(env, who.id))) return fail(404, 'no such account');
  const mine = await env.DB.prepare(`SELECT creator, creator_at FROM users WHERE id = ?`)
    .bind(who.id)
    .first<{ creator: string | null; creator_at: string | null }>();
  if (mine?.creator !== pass.m) {
    const t = now();
    // on the Marketplace from now: their space writes their name and picture to D1's row (people.ts)
    await setFlags(env, who.id, { creator: { code: pass.m, at: t } });
    return json({ creator: true, since: t }, 200, 'no-store');
  }
  return json({ creator: true, since: mine.creator_at }, 200, 'no-store');
}

/** A person's creator state as /v1/me and the admin's people list show it. */
export const creatorOf = (r: { creator?: unknown; trusted?: unknown }) => !!r.creator || !!r.trusted;
