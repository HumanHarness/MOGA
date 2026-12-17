// Becoming a Marketplace creator on MOGA Hub (the Hub's side is hub/creators.ts, docs/decisions/hub.md#creators). Only a
// creator may ask for a package to be listed; anyone signed in publishes to their private space. An invite code from
// trymoga.app makes one: MOGA redeems it there with the email of the account signed in (or the one given), or trades
// the pass this computer already keeps for a fresh one, and shows the Hub that pass. The beta pass kept on this
// computer (ops/beta.ts, what unlocks the app) is left as it is.
import { call as betaCall, keptToken } from './beta.ts';
import { authed, call, me, token } from './hub.ts';
import { coded } from '../core/error-code.ts';

type Answer = { token: string };

/** Words for trymoga.app's refusals of a code. */
const WHY: Record<string, string> = {
  invalid_code: 'that invite code does not exist',
  used_code: 'that invite code was used by someone else',
  expired_code: 'that invite code ran out',
  revoked: 'that invite was taken back',
  offline: 'trymoga.app is unreachable (offline?)',
  slow_down: 'too many tries; wait a minute',
  bad_code: 'that is not an invite code (MOGA-XXXX-XXXX)',
  invalid_email: 'that is not an email',
};

async function pass(i: { code?: string; email?: string }): Promise<string> {
  try {
    if (i.code) {
      const email = i.email?.trim() || (await me())?.email;
      if (!email) throw new Error('give the email the invite was for (email): this account has none');
      return (
        await betaCall<Answer>('POST', '/api/beta/redeem', {
          code: i.code,
          email,
        })
      ).token;
    }
    const kept = keptToken();
    if (!kept) throw new Error('give an invite code (code): this computer keeps no pass from trymoga.app');
    // a fresh pass: the kept one may be old, and trymoga.app refuses a member it took back
    return (await betaCall<Answer>('POST', '/api/beta/refresh', { token: kept })).token;
  } catch (e) {
    const code = (e as { code?: string }).code;
    throw code ? new Error(WHY[code] ?? `trymoga.app refused: ${code}`) : e;
  }
}

/** Makes the account signed in a Marketplace creator with an invite code (or the pass this computer keeps). */
export async function becomeCreator(i: { code?: string; email?: string } = {}) {
  if (!token()) throw coded('account/signed_out', {}, 'becoming a creator needs an account: sign in first (hub_sign_in)');
  const p = await pass(i);
  const r = await call<{ creator: true; since: string }>('/v1/me/creator', {
    method: 'POST',
    body: JSON.stringify({ pass: p }),
    headers: { ...authed(), 'content-type': 'application/json' },
  });
  // the session's user says creator from now on
  await me();
  return r;
}
