// Upload review on MOGA Hub (hub/review.ts, ops/hub-review.ts): a person's package is private (reachable by its URLs, in
// no list) until MOGA approves a request; trusted publishers are public at once; a private space has a quota. Against the
// Worker in this process (hub/local.ts), with WorkOS stood in for, as test/hub.test.ts does.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { AGENT_OPS } from '../agent/toolset.ts';
import { REPO, tmpProject } from './helpers.ts';

const people: Record<string, { id: string; email: string; first_name: string; last_name: string }> = {
  'code-eve': { id: 'user_eve', email: 'eve@example.com', first_name: 'Eve', last_name: 'Ng' },
  'code-tom': { id: 'user_tom', email: 'tom@example.com', first_name: 'Tom', last_name: '' },
};
let nextCode = 'code-eve';
const asked = new Map<string, number>();
const fakeWorkos = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const b = JSON.parse(body || '{}');
  res.setHeader('content-type', 'application/json');
  if (req.url === '/user_management/authorize/device')
    return res.end(JSON.stringify({ device_code: nextCode, user_code: 'C', verification_uri: 'x', verification_uri_complete: 'x', interval: 0 }));
  const n = (asked.get(b.device_code) ?? 0) + 1;
  asked.set(b.device_code, n);
  if (n < 2) return res.writeHead(400).end(JSON.stringify({ error: 'authorization_pending' }));
  asked.delete(b.device_code);
  res.end(JSON.stringify({ user: people[b.device_code] }));
});
await new Promise<void>((r) => fakeWorkos.listen(0, '127.0.0.1', r));
after(() => fakeWorkos.close());
// trymoga.app's invite codes, stood in for: a code redeemed with an email answers a pass signed with the beta's key;
// the member is named after the code, so one code is one member, as on the site
const betaKeys = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
const b64url = (b: Uint8Array) => Buffer.from(b).toString('base64url');
const signPass = async (m: string, email: string, days = 14, keys = betaKeys) => {
  const t = Math.floor(Date.now() / 1000);
  const body = b64url(new TextEncoder().encode(JSON.stringify({ v: 1, m, email, name: '', iat: t, exp: t + days * 86400 })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, keys.privateKey, new TextEncoder().encode(body)));
  return `${body}.${b64url(sig)}`;
};
const redeemed: { code: string; email: string }[] = [];
const revoked = new Set<string>();
const fakeBeta = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const b = JSON.parse(body || '{}');
  res.setHeader('content-type', 'application/json');
  if (req.url === '/api/beta/key')
    return res.end(JSON.stringify({ publicKey: b64url(new Uint8Array(await crypto.subtle.exportKey('raw', betaKeys.publicKey))) }));
  if (req.url === '/api/beta/redeem') {
    if (!String(b.code).startsWith('MOGA-')) return res.writeHead(404).end(JSON.stringify({ error: 'invalid_code' }));
    redeemed.push({ code: b.code, email: b.email });
    return res.end(JSON.stringify({ token: await signPass(`mem_${b.code}`, b.email) }));
  }
  if (req.url === '/api/beta/refresh') {
    const pass = JSON.parse(Buffer.from(String(b.token).split('.')[0], 'base64url').toString()) as { m: string; email: string };
    if (revoked.has(pass.m)) return res.writeHead(403).end(JSON.stringify({ error: 'revoked' }));
    return res.end(JSON.stringify({ token: await signPass(pass.m, pass.email) }));
  }
  res.writeHead(404).end('{}');
});
await new Promise<void>((r) => fakeBeta.listen(0, '127.0.0.1', r));
after(() => fakeBeta.close());
const betaUrl = `http://127.0.0.1:${(fakeBeta.address() as { port: number }).port}`;
process.env.MOGA_BETA_URL = betaUrl;
process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));

const env: Env = {
  DB: d1(),
  BLOBS: r2(),
  HUB_ADMIN_TOKEN: 'secret',
  WORKOS_CLIENT_ID: 'client_test',
  WORKOS_API: `http://127.0.0.1:${(fakeWorkos.address() as { port: number }).port}`,
  BETA_URL: betaUrl,
};
const { server, url: base } = await serve(env);
process.env.MOGA_HUB_URL = base;
delete process.env.MOGA_HUB_TOKEN;
after(() => server.close());

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);
const admin = { authorization: 'Bearer secret' };
/** Runs an operation as MOGA itself (its admin token), as the review tools are run. */
async function asMoga<T>(f: () => Promise<T>): Promise<T> {
  process.env.MOGA_HUB_TOKEN = 'secret';
  try {
    return await f();
  } finally {
    delete process.env.MOGA_HUB_TOKEN;
  }
}
async function signInAs(code: string) {
  await run('hub_sign_out');
  nextCode = code;
  const s = await run('hub_sign_in');
  await run('hub_sign_in_check', { device_code: s.device_code });
  return (await run('hub_sign_in_check', { device_code: s.device_code })).user;
}
function writeTile(tag: string, label: string) {
  const d = path.join(ctx.project.dir, 'components', tag);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'component.js'), `export default class extends HTMLElement {\n  renderAt() {\n    this.textContent = '${label}';\n  }\n}\n`);
  fs.writeFileSync(path.join(d, 'schema.json'), JSON.stringify({ title: `Tile ${label}`, description: `A tile that says ${label}`, properties: {} }));
}
const publish = (tag: string, version: string, extra: Record<string, unknown> = {}) =>
  run('hub_publish', { tag, version, name: tag, preview: false, tags: ['review-test'], ...extra });
const searched = async (q: string) => ((await run('hub_search', { query: q, kind: 'all' })).packages as { name: string }[]).map((p) => p.name);
const mine = async (): Promise<Record<string, any>> => Object.fromEntries(((await run('hub_mine')).packages as { name: string }[]).map((p) => [p.name, p]));

test('packages published before review stay public: the migration gives existing rows a safe default', async () => {
  await env.DB.prepare(`INSERT INTO packages (name, kind, tag, created_at, updated_at) VALUES ('old-one', 'component', 'old-one', 'x', 'x')`).run();
  const r = await env.DB.prepare(`SELECT visibility, review FROM packages WHERE name = 'old-one'`).first<{ visibility: string; review: string | null }>();
  assert.deepEqual({ ...r }, { visibility: 'public', review: null });
  await env.DB.prepare(`DELETE FROM packages WHERE name = 'old-one'`).run();
});

test('an upload is private: in no list, but its page and file open by their URLs, marked noindex', async () => {
  await signInAs('code-eve');
  writeTile('eve-tile', 'Eve');
  const r = await publish('eve-tile', '1.0.0');
  assert.equal(r.visibility, 'private');
  assert.equal(r.review, undefined, 'nobody asked for it to be public');

  assert.deepEqual(await searched('eve-tile'), []);
  assert.deepEqual(await searched('says Eve'), []);
  const items = (await (await fetch(`${base}/v1/items?q=eve`)).json()) as { items: unknown[] };
  assert.equal(items.items.length, 0);
  const hot = (await (await fetch(`${base}/v1/tags/hot?kind=all`)).json()) as { tags: { tag: string }[] };
  assert.ok(!hot.tags.some((t) => t.tag === 'review-test'));
  assert.equal((await fetch(`${base}/r/eve-tile.json`)).status, 404, 'not in the registry');

  // the detail page and the file answer anyone with the link, telling robots and caches to keep out
  const info = await fetch(`${base}/v1/packages/eve-tile`);
  assert.equal(info.status, 200);
  assert.equal(info.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.match(info.headers.get('cache-control') ?? '', /no-store/);
  const card = (await info.json()) as { visibility: string; versions: { url: string }[] };
  assert.equal(card.visibility, 'private');
  const file = await fetch(card.versions[0].url);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('x-robots-tag'), 'noindex, nofollow');
  // its owner imports it by name like any package
  const other = createContext(tmpProject());
  await registry.run('hub_import', { name: 'eve-tile' }, other);
  assert.ok(fs.existsSync(path.join(other.project.dir, 'components', 'eve-tile', 'component.js')));
  // and sees it in 我的 as private; nobody can favorite it
  assert.equal((await mine())['eve-tile'].visibility, 'private');
  await assert.rejects(run('hub_favorite', { name: 'eve-tile' }), /private/);
});

test('admin-only routes refuse anyone but MOGA', async () => {
  assert.equal((await fetch(`${base}/v1/admin/reviews`)).status, 401);
  const session = JSON.parse(fs.readFileSync(path.join(process.env.MOGA_HOME!, 'hub.json'), 'utf8')).token as string;
  const eve = { authorization: `Bearer ${session}` };
  for (const [p, method] of [
    ['/v1/admin/reviews', 'GET'],
    ['/v1/admin/reviews', 'POST'],
    ['/v1/admin/users', 'GET'],
    ['/v1/admin/users/user_eve', 'POST'],
  ])
    assert.equal(
      (await fetch(base + p, { method, headers: eve, body: method === 'POST' ? JSON.stringify({ approve: ['eve-tile'], trusted: true }) : undefined })).status,
      403,
      p,
    );
  await assert.rejects(run('hub_review', { list: true }), /only MOGA reviews/);
  await assert.rejects(run('hub_trust', { user: 'user_eve' }), /only MOGA reviews/);
  assert.equal((await fetch(`${base}/v1/admin/reviews`, { headers: admin })).status, 200);
});

test('only a Marketplace creator asks for a listing: an invite code from trymoga.app makes one, once', async () => {
  // Eve is signed in, with a private package and no invite yet
  assert.equal((await run('hub_me')).user.creator, false);
  await assert.rejects(run('hub_request_public', { name: 'eve-tile' }), /only a Marketplace creator/);
  writeTile('eve-wish', 'Wish');
  await assert.rejects(publish('eve-wish', '1.0.0', { request_public: true }), /only a Marketplace creator/);
  assert.equal((await mine())['eve-wish'], undefined, 'refused before anything was kept');
  // publishing privately is anyone's
  assert.equal((await publish('eve-wish', '1.0.0')).visibility, 'private');
  assert.equal((await mine())['eve-tile'].review, undefined, 'nothing was asked');

  await assert.rejects(run('hub_creator'), /give an invite code/);
  await assert.rejects(run('hub_creator', { code: 'nope' }), /does not exist/);
  const made = await run('hub_creator', { code: 'MOGA-EVE1-CODE' });
  assert.equal(made.creator, true);
  assert.deepEqual(redeemed.at(-1), { code: 'MOGA-EVE1-CODE', email: 'eve@example.com' }, 'redeemed with the account’s email');
  assert.equal((await run('hub_me')).user.creator, true);
  assert.equal((await run('hub_creator', { code: 'MOGA-EVE1-CODE' })).since, made.since, 'again: nothing changes');

  // the Hub takes only a fresh pass the beta's key signed
  const session = JSON.parse(fs.readFileSync(path.join(process.env.MOGA_HOME!, 'hub.json'), 'utf8')).token as string;
  const send = (pass: string) =>
    fetch(`${base}/v1/me/creator`, {
      method: 'POST',
      headers: { authorization: `Bearer ${session}`, 'content-type': 'application/json' },
      body: JSON.stringify({ pass }),
    });
  const other = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  assert.equal((await send(await signPass('mem_forged', 'eve@example.com', 14, other))).status, 403);
  assert.equal((await send(await signPass('mem_old', 'eve@example.com', -1))).status, 403);
  assert.equal((await send('not.a.pass')).status, 403);

  // one invite makes one account a creator
  await signInAs('code-tom');
  assert.equal((await run('hub_me')).user.creator, false);
  await assert.rejects(run('hub_creator', { code: 'MOGA-EVE1-CODE', email: 'eve@example.com' }), /another MOGA Hub account/);
  // the invite this computer was unlocked with, traded for a fresh pass; one taken back is refused
  fs.writeFileSync(
    path.join(process.env.MOGA_HOME!, 'beta.json'),
    JSON.stringify({ token: await signPass('mem_tom', 'tom@work.example'), key: '', checked: 0 }),
  );
  revoked.add('mem_tom');
  await assert.rejects(run('hub_creator'), /taken back/);
  revoked.delete('mem_tom');
  assert.equal((await run('hub_creator')).creator, true);
  fs.rmSync(path.join(process.env.MOGA_HOME!, 'beta.json'));

  // staff take it away and give it by hand, leaving trusted as it is
  const off = await asMoga(() => run('hub_trust', { user: 'user_tom', creator: false }));
  assert.deepEqual([off.creator, off.trusted], [false, false]);
  const people = await asMoga(() => run('hub_users', { query: 'user_tom' }));
  assert.equal(people.users[0].creator, false);
  const on = await asMoga(() => run('hub_trust', { user: 'user_tom', creator: true }));
  assert.deepEqual([on.creator, on.trusted], [true, false]);
  await signInAs('code-eve');
  await run('hub_delete', { name: 'eve-wish' });
});

test('a request waits for MOGA: rejected with a reason its owner reads, asked again, approved and listed', async () => {
  const asked = await run('hub_request_public', { name: 'eve-tile' });
  assert.deepEqual([asked.visibility, asked.review], ['private', 'pending']);
  assert.equal((await mine())['eve-tile'].review, 'pending');
  assert.deepEqual(await searched('eve-tile'), [], 'still private while pending');

  const queue = await asMoga(() => run('hub_review', { list: true }));
  assert.equal(queue.total, 1);
  const [q] = queue.requests;
  assert.deepEqual([q.name, q.kind, q.version, q.state], ['eve-tile', 'component', '1.0.0', 'pending']);
  assert.match(q.uploader, /^Eve Ng, 0\.00 GB of 10\.00 GB$/);
  assert.equal(q.page, 'https://trymoga.app/market/eve-tile');
  const full = await asMoga(() => run('hub_review', { full: true }));
  assert.equal(full.requests[0].uploader.trusted, false);
  assert.equal(full.requests[0].package.description, 'A tile that says Eve');
  assert.equal(full.requests[0].items[0].name, 'eve-tile');

  await assert.rejects(
    asMoga(() => run('hub_review', { reject: [String(q.id)] })),
    /needs a reason/,
  );
  const no = await asMoga(() => run('hub_review', { reject: [String(q.id)], reason: 'the cover shows a real brand' }));
  assert.deepEqual(no.decided, [{ id: String(q.id), name: 'eve-tile', state: 'rejected', scope: 'package' }]);
  const mineNow = (await mine())['eve-tile'];
  assert.deepEqual([mineNow.visibility, mineNow.review, mineNow.review_reason], ['private', 'rejected', 'the cover shows a real brand']);
  assert.equal((await run('hub_info', { name: 'eve-tile' })).review_reason, 'the cover shows a real brand', 'its owner reads why');
  const stranger = (await (await fetch(`${base}/v1/packages/eve-tile`)).json()) as { review: string; review_reason?: string };
  assert.deepEqual([stranger.review, stranger.review_reason], ['rejected', undefined], 'nobody else does');

  await run('hub_request_public', { name: 'eve-tile' });
  const again = await asMoga(() => run('hub_review', {}));
  assert.equal(again.requests.length, 1);
  assert.notEqual(again.requests[0].id, q.id, 'a new request');
  await asMoga(() => run('hub_review', { approve: ['eve-tile'] }));
  assert.deepEqual(await searched('eve-tile'), ['eve-tile']);
  const yes = (await mine())['eve-tile'];
  assert.deepEqual([yes.visibility, yes.review, yes.review_reason], ['public', 'approved', undefined]);
  assert.equal((await fetch(`${base}/v1/packages/eve-tile`)).headers.get('x-robots-tag'), null);
  const history = await asMoga(() => run('hub_review', { state: 'all' }));
  assert.deepEqual(history.requests.map((r: { state: string }) => r.state).sort(), ['approved', 'rejected']);
});

test('an untrusted owner’s update of a public package waits for review while the approved version stays listed', async () => {
  const version = async () => ((await run('hub_search', { query: 'eve-tile' })).packages as { name: string; version: string }[])[0]?.version;
  writeTile('eve-tile', 'Eve 2');
  const up = await publish('eve-tile', '1.0.1');
  assert.deepEqual([up.visibility, up.review, up.waiting, up.latest], ['public', 'pending', '1.0.1', '1.0.0']);
  assert.equal(await version(), '1.0.0', 'still listed, at the version approved before');
  const info = await run('hub_info', { name: 'eve-tile' });
  assert.equal(info.version, '1.0.0');
  const waiting = info.versions.find((v: { version: string }) => v.version === '1.0.1');
  assert.equal(waiting.state, 'pending');
  assert.equal((await fetch(waiting.url)).status, 200, 'MOGA previews the update by its link');
  const [q] = (await asMoga(() => run('hub_review', {}))).requests;
  assert.deepEqual([q.name, q.version, q.scope], ['eve-tile', '1.0.1', 'version']);

  // rejected: never listed; the package stays public as it was
  const no = await asMoga(() => run('hub_review', { reject: [String(q.id)], reason: 'the new cover is blurry' }));
  assert.deepEqual([no.decided[0].scope, no.decided[0].version], ['version', '1.0.1']);
  assert.equal(await version(), '1.0.0');
  const mineNow = (await mine())['eve-tile'];
  assert.deepEqual([mineNow.visibility, mineNow.review, mineNow.review_reason], ['public', 'rejected', 'the new cover is blurry']);
  assert.equal((await fetch(waiting.url)).status, 410);

  // an update sent while another waits replaces it; approved, it becomes the latest
  writeTile('eve-tile', 'Eve 3');
  await publish('eve-tile', '1.0.2');
  writeTile('eve-tile', 'Eve 4');
  await publish('eve-tile', '1.0.3');
  const queue = (await asMoga(() => run('hub_review', {}))).requests;
  assert.deepEqual(
    queue.map((r: { version: string }) => r.version),
    ['1.0.3'],
  );
  assert.match((await run('hub_info', { name: 'eve-tile' })).versions.find((v: { version: string }) => v.version === '1.0.2').reason, /replaced by 1\.0\.3/);
  await asMoga(() => run('hub_review', { approve: ['eve-tile'] }));
  assert.equal(await version(), '1.0.3');
  assert.equal((await mine())['eve-tile'].review, 'approved');

  // a takedown is a rejection of the package itself (no update waiting): private again, with why
  await asMoga(() => run('hub_review', { reject: ['eve-tile'], reason: 'reported' }));
  assert.deepEqual(await searched('eve-tile'), []);
  assert.equal((await mine())['eve-tile'].review_reason, 'reported');
});

test('a detail page tells MOGA what it needs for its inline controls, and nobody else; the controls are the admin routes', async () => {
  await run('hub_request_public', { name: 'eve-tile' });
  const session = JSON.parse(fs.readFileSync(path.join(process.env.MOGA_HOME!, 'hub.json'), 'utf8')).token as string;
  const eve = { authorization: `Bearer ${session}` };
  const page = async (headers: Record<string, string> = {}) => {
    const r = await fetch(`${base}/v1/packages/eve-tile`, { headers });
    return { body: (await r.json()) as Record<string, any>, cache: r.headers.get('cache-control') };
  };
  assert.equal(((await (await fetch(`${base}/v1/me`, { headers: admin })).json()) as { admin?: boolean }).admin, true, 'the site knows MOGA is signed in');
  assert.equal(((await (await fetch(`${base}/v1/me`, { headers: eve })).json()) as { admin?: boolean }).admin, undefined);

  const moga = await page(admin);
  assert.equal(moga.cache, 'private, no-store');
  assert.deepEqual(
    { ...moga.body.moderation, request: { ...moga.body.moderation.request, requested: undefined } },
    {
      owner: 'user_eve',
      trusted: false,
      request: { id: moga.body.moderation.request.id, scope: 'package', version: '1.0.3', requested: undefined },
    },
  );
  assert.equal((await page(eve)).body.moderation, undefined, 'its owner sees no admin controls');
  assert.equal((await page()).body.moderation, undefined, 'nor does anyone else');

  // the controls call the admin routes, which refuse anyone but MOGA
  const approve = (headers: Record<string, string>) =>
    fetch(`${base}/v1/admin/reviews`, { method: 'POST', headers, body: JSON.stringify({ approve: [moga.body.moderation.request.id] }) });
  const trust = (headers: Record<string, string>) =>
    fetch(`${base}/v1/admin/users/${moga.body.moderation.owner}`, { method: 'POST', headers, body: JSON.stringify({ trusted: true }) });
  assert.equal((await approve(eve)).status, 403);
  assert.equal((await trust(eve)).status, 403);
  assert.equal((await approve({})).status, 401);
  assert.equal((await approve(admin)).status, 200);
  assert.equal((await trust(admin)).status, 200);
  const after = await page(admin);
  assert.deepEqual([after.body.visibility, after.body.moderation.trusted, after.body.moderation.request], ['public', true, undefined]);
  // as it was for the tests after this one
  await asMoga(() => run('hub_trust', { user: 'user_eve', trusted: false }));
  await asMoga(() => run('hub_review', { reject: ['eve-tile'], reason: 'reported' }));
});

test('several requests are decided at once, and trust marks their uploader', async () => {
  for (const t of ['eve-a', 'eve-b', 'eve-c']) {
    writeTile(t, t);
    await publish(t, '1.0.0', { request_public: true });
  }
  const ids = (await asMoga(() => run('hub_review', {}))).requests.map((r: { id: number; name: string }) => [r.name, r.id]);
  assert.deepEqual(
    ids.map(([n]: [string]) => n),
    ['eve-a', 'eve-b', 'eve-c'],
    'oldest first',
  );
  const r = await asMoga(() => run('hub_review', { approve: [String(ids[0][1]), String(ids[1][1]), 'no-such-package'], trust: true }));
  assert.deepEqual(
    r.decided.map((d: { name?: string; state?: string; error?: string }) => d.state ?? d.error),
    ['approved', 'approved', 'no such request or package'],
  );
  assert.deepEqual((await searched('eve-')).sort(), ['eve-a', 'eve-b']);
  const users = (await asMoga(() => run('hub_users', { query: 'eve' }))).users;
  assert.deepEqual([users[0].id, users[0].trusted, users[0].pending], ['user_eve', true, 1]);
  // trusted now: what Eve still has waiting goes public by her own request, at once
  assert.equal((await run('hub_request_public', { name: 'eve-c' })).visibility, 'public');
  await asMoga(() => run('hub_trust', { user: 'user_eve', trusted: false }));
});

test('a trusted publisher is public at once, unless they keep it private', async () => {
  await signInAs('code-tom');
  await asMoga(() => run('hub_trust', { user: 'user_tom' }));
  writeTile('tom-tile', 'Tom');
  assert.equal((await publish('tom-tile', '1.0.0')).visibility, 'public');
  assert.deepEqual(await searched('tom-tile'), ['tom-tile']);
  writeTile('tom-tile', 'Tom 2');
  assert.equal((await publish('tom-tile', '1.0.1')).visibility, 'public', 'an update stays public');
  writeTile('tom-draft', 'Draft');
  assert.equal((await publish('tom-draft', '1.0.0', { private: true })).visibility, 'private');
  assert.deepEqual(await searched('tom-draft'), []);
  // MOGA publishes officially, as before
  await asMoga(async () => {
    writeTile('official-tile', 'Official');
    assert.equal((await run('hub_publish', { tag: 'official-tile', version: '1.0.0', name: '@moga/review-tile', preview: false })).visibility, 'public');
  });
});

test('a private space holds 10 GB in the Plus trial a new account starts with; an upload past it is refused with what it needs', async () => {
  const before = (await asMoga(() => run('hub_users', { query: 'user_tom' }))).users[0];
  assert.equal(before.quota, 10 * 1024 ** 3);
  assert.ok(before.used > 0, 'the private draft counts');
  const draft = (await mine())['tom-draft'];
  assert.equal(before.used, draft.size, 'public packages count nothing');
  await asMoga(() => run('hub_trust', { user: 'user_tom', trusted: false, quota: before.used + 10 }));
  writeTile('tom-big', 'Something new and longer than ten bytes');
  await assert.rejects(publish('tom-big', '1.0.0'), /your private space \(\d+ MB\) has .* left and this needs/);
  const res = await fetch(`${base}/v1/admin/users/user_tom`, { method: 'POST', headers: admin, body: JSON.stringify({ quota: null }) });
  assert.deepEqual(((await res.json()) as { quota: number }).quota, 10 * 1024 ** 3, "null goes back to the plan's");
  assert.equal((await publish('tom-big', '1.0.0')).visibility, 'private');
});

test('the CLI and MCP review with the admin token: list, approve by id, reject with a reason', async () => {
  await run('hub_request_public', { name: 'tom-big' });
  await run('hub_request_public', { name: 'tom-draft' });
  const dir = tmpProject();
  const cli = (...a: string[]) =>
    new Promise<any>((ok, no) =>
      execFile(
        process.execPath,
        [path.join(REPO, 'cli/moga.ts'), ...a],
        { cwd: dir, env: { ...process.env, MOGA_HUB_URL: base, MOGA_HUB_TOKEN: 'secret' } },
        (e, out, err) => (e ? no(new Error(err || e.message)) : ok(JSON.parse(out))),
      ),
    );
  const listed = await cli('hub-review', '--list');
  const id = (n: string) => String(listed.requests.find((r: { name: string }) => r.name === n).id);
  assert.deepEqual(
    (await cli('hub-review', '--approve', id('tom-big'))).decided.map((d: { state: string }) => d.state),
    ['approved'],
  );
  // the Hub's staff review with the command line, not through an agent (issue #1905)
  for (const n of ['hub_review', 'hub_trust', 'hub_users', 'hub_request_public']) assert.ok(!AGENT_OPS.has(n), n);
  const client = new Client({ name: 'moga-test', version: '0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [path.join(REPO, 'cli/moga.ts'), 'mcp', '--project', dir],
      env: { ...(process.env as Record<string, string>), MOGA_MCP_TOOLS: 'all', MOGA_HUB_URL: base, MOGA_HUB_TOKEN: 'secret' },
    }),
  );
  try {
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const n of ['hub_review', 'hub_trust', 'hub_users', 'hub_request_public']) assert.ok(!names.includes(n), n);
    const r = await client.callTool({ name: 'hub_review', arguments: { reject: [id('tom-draft')], reason: 'not finished' } });
    assert.equal(r.isError, true);
  } finally {
    await client.close();
  }
  assert.notEqual((await mine())['tom-draft'].review, 'rejected');
});
