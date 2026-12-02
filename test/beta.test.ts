// The beta pass (ops/beta.ts) against a stand-in for trymoga.app that signs passes as the real one does: a redeemed
// pass is kept and checked offline, unlocking is once (a pass never runs out, offline for however long), a revoked
// member is locked out the next time the app is online, a forged pass is refused, and the waitlist solves the robot check before it applies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createChallenge } from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/web/pbkdf2';
import { apply, betaStatus, invites, readPass, redeem, REFRESH_MS, signOut } from '../ops/beta.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
process.env.MOGA_BETA_URL = 'https://beta.test';
const saved = () => path.join(process.env.MOGA_HOME!, 'beta.json');

const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
const keys = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
const publicKey = b64(new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey)));
async function sign(email: string, days = 14) {
  const now = Math.floor(Date.now() / 1000);
  const body = b64(new TextEncoder().encode(JSON.stringify({ v: 1, m: 'mem_1', email, name: 'Ada', iat: now, exp: now + days * 86400 })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, keys.privateKey, new TextEncoder().encode(body)));
  return { token: `${body}.${b64(sig)}`, expiresAt: (now + days * 86400) * 1000, member: { email, name: 'Ada' } };
}

/** What the stand-in does: answers by route, and remembers what it was asked. */
const site = { revoked: false, offline: false, calls: [] as { route: string; body?: Record<string, unknown> }[] };
globalThis.fetch = (async (url: string, init?: RequestInit) => {
  if (site.offline) throw new TypeError('fetch failed');
  const route = new URL(url).pathname;
  const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
  site.calls.push({ route, ...(body ? { body } : {}) });
  const json = (status: number, v: unknown) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
  if (route === '/api/beta/key') return json(200, { publicKey });
  if (route === '/api/beta/redeem') return body!.name ? json(200, await sign(String(body!.email))) : json(400, { error: 'need_profile' });
  if (route === '/api/beta/refresh') return site.revoked ? json(403, { error: 'revoked' }) : json(200, await sign('ada@example.com'));
  if (route === '/api/beta/invites') return json(200, { quota: 3, codes: [] });
  if (route === '/api/beta/challenge')
    return json(200, await createChallenge({ algorithm: 'PBKDF2/SHA-256', cost: 1, counter: 50, deriveKey, hmacSignatureSecret: 'x' }));
  if (route === '/api/beta/apply') return body!.email === 'bad' ? json(400, { error: 'invalid', field: 'email' }) : json(200, { ok: true });
  return json(404, { error: 'not_found' });
}) as typeof fetch;

test('locked until redeemed; a new member is asked who they are first', async () => {
  assert.deepEqual(await betaStatus(), { unlocked: false, reason: 'none', server: 'https://beta.test' });
  await assert.rejects(redeem({ code: 'MOGA-AAAA-BBBB', email: 'ada@example.com' }), { message: 'need_profile' });
  const s = await redeem({ code: 'MOGA-AAAA-BBBB', email: 'ada@example.com', name: 'Ada', about: 'x', useCase: 'y' });
  assert.equal(s.unlocked, true);
  assert.equal((await betaStatus()).member?.email, 'ada@example.com');
  assert.deepEqual((await invites()).quota, 3);
});

test('the pass holds offline, is traded in once it is old, and a revoked member is locked out', async () => {
  const age = (ms: number) => fs.writeFileSync(saved(), JSON.stringify({ ...JSON.parse(fs.readFileSync(saved(), 'utf8')), checked: Date.now() - ms }));
  site.calls.length = 0;
  assert.equal((await betaStatus()).unlocked, true);
  assert.equal(site.calls.length, 0, 'a fresh pass is checked without the network');
  age(REFRESH_MS + 1000);
  site.offline = true;
  assert.equal((await betaStatus()).unlocked, true, 'offline: still unlocked');
  site.offline = false;
  assert.equal((await betaStatus('0.3.0')).unlocked, true);
  assert.deepEqual(site.calls.at(-1), { route: '/api/beta/refresh', body: { token: site.calls.at(-1)!.body!.token, appVersion: '0.3.0' } });
  age(REFRESH_MS + 1000);
  site.revoked = true;
  assert.deepEqual(await betaStatus(), { unlocked: false, reason: 'revoked', server: 'https://beta.test' });
  assert.equal(fs.existsSync(saved()), false);
  site.revoked = false;
});

test('unlocking is once: a pass past its date stays unlocked offline, for however long', async () => {
  const old = await sign('ada@example.com', -400);
  fs.writeFileSync(saved(), JSON.stringify({ token: old.token, key: publicKey, checked: Date.now() - 400 * 86400 * 1000 }));
  site.offline = true;
  const s = await betaStatus();
  site.offline = false;
  assert.equal(s.unlocked, true);
  assert.equal(s.member?.email, 'ada@example.com');
});

test('a pass not signed by the beta key is refused, and signing out forgets the pass', async () => {
  const s = await sign('eve@example.com');
  const forged = `${s.token.split('.')[0]}.${b64(new Uint8Array(64))}`;
  assert.equal(await readPass(publicKey, forged), null);
  fs.writeFileSync(saved(), JSON.stringify({ token: forged, key: publicKey, checked: Date.now() }));
  assert.equal((await betaStatus()).unlocked, false);
  await redeem({ code: 'MOGA-AAAA-BBBB', email: 'ada@example.com', name: 'Ada' });
  assert.equal(signOut().unlocked, false);
  assert.equal((await betaStatus()).unlocked, false);
});

test('joining the waitlist solves the robot check, says where it came from, and names a bad field', async () => {
  site.calls.length = 0;
  assert.deepEqual(await apply({ email: 'ada@example.com', name: 'Ada', about: 'x', useCase: 'y' }), { ok: true, email: 'ada@example.com' });
  const sent = site.calls.at(-1)!.body!;
  assert.equal(sent.source, 'desktop');
  assert.match(String(sent.altcha), /^[A-Za-z0-9+/=]+$/);
  await assert.rejects(apply({ email: 'bad', name: 'Ada', about: 'x', useCase: 'y' }), { message: 'invalid_email' });
});
