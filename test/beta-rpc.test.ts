// beta, beta_redeem, beta_apply, beta_tags, beta_related_tags, beta_invites and beta_sign_out over HTTP and the Studio's
// Hono client, the calls the lock screen and Settings › Beta make: the pass is the computer's, whichever project the
// URL names; trymoga.app's refusals keep their codes, and input the schema does not take is refused before anything is
// sent. Against a stand-in for trymoga.app in this process that signs passes as the real one does.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const keys = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
const asked: { route: string; body?: Record<string, unknown> }[] = [];
const tags = [
  { id: 'vtuber', label: 'vtuber', seed: true, count: 9 },
  { id: 'editor', label: 'editor', seed: true, count: 4 },
];
const site = http.createServer(async (req, res) => {
  let raw = '';
  for await (const c of req) raw += c;
  const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined;
  const route = new URL(req.url!, 'http://x').pathname;
  asked.push({ route, ...(body ? { body } : {}) });
  const json = (status: number, v: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
  if (route === '/api/beta/key') return json(200, { publicKey: b64(new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey))) });
  if (route === '/api/beta/redeem') {
    if (body!.code !== 'MOGA-AAAA-BBBB') return json(404, { error: 'invalid_code' });
    const now = Math.floor(Date.now() / 1000);
    const pass = b64(new TextEncoder().encode(JSON.stringify({ v: 1, m: 'mem_1', email: body!.email, name: 'Ada', iat: now, exp: now + 86400 })));
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, keys.privateKey, new TextEncoder().encode(pass)));
    return json(200, { token: `${pass}.${b64(sig)}`, expiresAt: (now + 86400) * 1000, member: { email: body!.email, name: 'Ada' } });
  }
  if (route === '/api/beta/invites')
    return json(200, { quota: 2, codes: [{ code: 'MOGA-CCCC-DDDD', link: 'https://trymoga.app/join?c=1', state: 'available', usedBy: null, usedAt: null }] });
  if (route === '/api/beta/tags') return json(200, { tags });
  if (route === '/api/beta/tags/vtuber/related') return json(200, { tags: [{ ...tags[1], together: 3 }] });
  if (route === '/api/beta/challenge') return json(200, { off: true });
  if (route === '/api/beta/apply') return body!.email === 'bad' ? json(400, { error: 'invalid', field: 'email' }) : json(200, { ok: true });
  json(404, { error: 'not_found' });
});
await new Promise<void>((r) => site.listen(0, '127.0.0.1', r));
after(() => site.close());
process.env.MOGA_BETA_URL = `http://127.0.0.1:${(site.address() as { port: number }).port}`;
process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));

test('the lock screen and Settings › Beta unlock, join the waitlist, list invites and sign out through HTTP and Hono', async () => {
  const { createHandler, withProjects, listen } = await import('../server/http.ts');
  const ctx = createContext(tmpProject());
  const other = createContext(tmpProject());
  const e = (await registry.run('open_project', { dir: other.project.dir }, ctx)) as { id: string };
  const srv = await listen(
    withProjects(createHandler(ctx.project, { registry, ctx }), (id) => {
      assert.equal(id, e.id);
      return createHandler(other.project, { registry, ctx: other });
    }),
  );
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  const scoped = `${base}/p/${e.id}`;
  const server = process.env.MOGA_BETA_URL!;
  const plain = (at: string, op: string, body?: object) => fetch(`${at}/api/ops/${op}`, { method: 'POST', body: JSON.stringify(body) });
  const refused = async (r: Promise<{ json(): Promise<unknown> }>) => {
    const b = (await (await r).json()) as { ok: boolean; error?: string };
    assert.equal(b.ok, false);
    return b.error as string;
  };
  try {
    // locked, from every project; a code the site does not know keeps its refusal
    const locked = { unlocked: false, reason: 'none', server };
    assert.deepEqual(await (await requestOperation(base, 'beta', {})).json(), { ok: true, result: locked });
    assert.deepEqual(await (await plain(scoped, 'beta')).json(), { ok: true, result: locked });
    assert.equal(await refused(requestOperation(scoped, 'beta_invites', {})), 'locked');
    assert.equal(await refused(requestOperation(scoped, 'beta_redeem', { code: 'MOGA-ZZZZ-ZZZZ', email: 'ada@example.com' })), 'invalid_code');

    // the code and the email unlock this computer for every project
    const unlocked = { unlocked: true, member: { email: 'ada@example.com', name: 'Ada' }, server };
    const redeemed = await (await requestOperation(scoped, 'beta_redeem', { code: 'MOGA-AAAA-BBBB', email: 'ada@example.com', appVersion: '0.3.0' })).json();
    assert.deepEqual(redeemed, { ok: true, result: unlocked });
    assert.deepEqual(asked.find((a) => a.route === '/api/beta/redeem' && a.body?.code === 'MOGA-AAAA-BBBB')?.body, {
      code: 'MOGA-AAAA-BBBB',
      email: 'ada@example.com',
      appVersion: '0.3.0',
    });
    assert.deepEqual(await (await plain(base, 'beta')).json(), { ok: true, result: unlocked });
    const invites = await (await requestOperation(base, 'beta_invites', {})).json();
    assert.ok(invites.ok);
    assert.deepEqual([invites.result.quota, invites.result.codes.map((c) => [c.code, c.state])], [2, [['MOGA-CCCC-DDDD', 'available']]]);

    // the waitlist's tags, those chosen together, and an application; a bad field keeps its name
    assert.deepEqual(await (await requestOperation(scoped, 'beta_tags', {})).json(), { ok: true, result: { tags } });
    const related = await (await requestOperation(base, 'beta_related_tags', { id: 'vtuber', limit: 20 })).json();
    assert.deepEqual(related, { ok: true, result: { tags: [{ ...tags[1], together: 3 }] } });
    assert.ok(asked.some((a) => a.route === '/api/beta/tags/vtuber/related'));
    const application = { email: 'bo@example.com', name: 'Bo', useCase: 'Launch films', tags: ['vtuber'], platforms: ['bilibili' as const], lang: 'en' };
    assert.deepEqual(await (await requestOperation(scoped, 'beta_apply', application)).json(), { ok: true, result: { ok: true, email: 'bo@example.com' } });
    const sent = asked.findLast((a) => a.route === '/api/beta/apply')!.body!;
    assert.deepEqual([sent.email, sent.platforms, sent.lang], ['bo@example.com', ['bilibili'], 'en']);
    assert.equal(await refused(plain(base, 'beta_apply', { ...application, email: 'bad' })), 'invalid_email');

    // input the schema does not take
    assert.match(await refused(plain(base, 'beta_redeem', { code: 'MOGA-AAAA-BBBB' })), /email/);
    assert.match(await refused(plain(scoped, 'beta_apply', { ...application, platforms: ['myspace'] })), /platforms/);
    assert.match(await refused(plain(base, 'beta_related_tags', {})), /id/);

    // signing out forgets the pass for every project
    assert.deepEqual(await (await plain(scoped, 'beta_sign_out', {})).json(), { ok: true, result: locked });
    assert.deepEqual(await (await requestOperation(base, 'beta', {})).json(), { ok: true, result: locked });
  } finally {
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
