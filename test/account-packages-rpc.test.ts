// hub_mine, hub_cover, hub_unlist, hub_relist, hub_delete, hub_request_public and hub_creator over HTTP and the Studio's
// Hono client, the calls Settings › 账号's packages and creator row, the start screen's space and the Marketplace's 我的
// make: a package is local to the project in the request URL, refusals keep their messages, and input the schema does
// not take is refused before anything is sent. Against the Hub in this process, with WorkOS and trymoga.app's invite
// codes stood in for: no network beyond this computer.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { d1, fakeWorkos, r2, serve } from '../hub/local.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const workos = await fakeWorkos({ id: 'user_di', email: 'di@example.com', first_name: 'Di' });
after(() => workos.server.close());
// trymoga.app redeems a MOGA- code with an email for a pass signed with the beta's key
const keys = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
const b64url = (b: Uint8Array) => Buffer.from(b).toString('base64url');
const beta = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const b = JSON.parse(body || '{}');
  res.setHeader('content-type', 'application/json');
  if (req.url === '/api/beta/key') return res.end(JSON.stringify({ publicKey: b64url(new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey))) }));
  if (req.url !== '/api/beta/redeem' || !String(b.code).startsWith('MOGA-')) return res.writeHead(404).end(JSON.stringify({ error: 'invalid_code' }));
  const t = Math.floor(Date.now() / 1000);
  const pass = b64url(new TextEncoder().encode(JSON.stringify({ v: 1, m: `mem_${b.code}`, email: b.email, name: '', iat: t, exp: t + 86400 })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, keys.privateKey, new TextEncoder().encode(pass)));
  res.end(JSON.stringify({ token: `${pass}.${b64url(sig)}` }));
});
await new Promise<void>((r) => beta.listen(0, '127.0.0.1', r));
after(() => beta.close());
const betaUrl = `http://127.0.0.1:${(beta.address() as { port: number }).port}`;
process.env.MOGA_BETA_URL = betaUrl;
process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
delete process.env.MOGA_HUB_TOKEN;
const hub = await serve({ DB: d1(), BLOBS: r2(), WORKOS_CLIENT_ID: 'client_test', WORKOS_API: workos.url, BETA_URL: betaUrl });
process.env.MOGA_HUB_URL = hub.url;
after(() => hub.server.close());

test("Settings › 账号 lists, covers, takes off, puts back, asks to list and deletes one's packages through HTTP and Hono", async () => {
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
  const plain = (at: string, op: string, body?: object) => fetch(`${at}/api/ops/${op}`, { method: 'POST', body: JSON.stringify(body) });
  const refused = async (r: Promise<{ json(): Promise<unknown> }>) => {
    const b = (await (await r).json()) as { ok: boolean; error?: string };
    assert.equal(b.ok, false);
    return b.error as string;
  };
  try {
    // signed out: what needs an account says so
    assert.match(
      await refused(requestOperation(scoped, 'hub_unlist', { name: 'di-price' })),
      /taking a package off needs an account: sign in first \(hub_sign_in\)/,
    );
    assert.equal(
      await refused(requestOperation(base, 'hub_creator', { code: 'MOGA-DI01-CODE' })),
      'becoming a creator needs an account: sign in first (hub_sign_in)',
    );
    const s = (await registry.run('hub_sign_in', {}, ctx)) as { device_code: string };
    await registry.run('hub_sign_in_check', { device_code: s.device_code }, ctx);
    await registry.run('hub_sign_in_check', { device_code: s.device_code }, ctx);

    // a package published from the other project is local there, through each client, and not here
    const d = path.join(other.project.dir, 'components', 'price-tag');
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(
      path.join(d, 'component.js'),
      "export default class extends HTMLElement {\n  renderAt(t, props) {\n    this.textContent = 'Di ' + props.value;\n  }\n}\n",
    );
    fs.writeFileSync(
      path.join(d, 'schema.json'),
      JSON.stringify({ title: 'Price tag', description: 'A price', properties: { value: { type: 'number', default: 9 } } }),
    );
    await registry.run('hub_publish', { tag: 'price-tag', version: '1.0.0', name: 'di-price', preview: false }, other);
    const there = await (await requestOperation(scoped, 'hub_mine', {})).json();
    assert.ok(there.ok);
    assert.deepEqual(
      there.result.packages.map((c) => [c.name, c.version, c.local, c.visibility]),
      [['di-price', '1.0.0', true, 'private']],
    );
    const here = await (await plain(base, 'hub_mine', {})).json();
    assert.deepEqual(
      here.result.packages.map((c: { local: boolean }) => c.local),
      [false],
    );
    assert.match(await refused(requestOperation(base, 'hub_mine', { space: 'org_nowhere' })), /org_nowhere|organization/);

    // a chosen cover, then the packed ones again; one of image, image_data or reset
    assert.equal(await refused(requestOperation(scoped, 'hub_cover', { name: 'di-price' })), 'give image, image_data or reset: true, one of them');
    const jpg = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(32, 2)]).toString('base64');
    const covered = await (await requestOperation(scoped, 'hub_cover', { name: 'di-price', image_data: jpg })).json();
    assert.ok(covered.ok && covered.result.cover);
    assert.equal(covered.result.name, 'di-price');
    assert.deepEqual(await (await plain(base, 'hub_cover', { name: 'di-price', reset: true })).json(), { ok: true, result: { name: 'di-price', cover: null } });

    // only a Marketplace creator asks for a listing; an invite code makes one
    assert.match(await refused(requestOperation(scoped, 'hub_request_public', { name: 'di-price' })), /only a Marketplace creator/);
    assert.equal(await refused(plain(base, 'hub_creator', {})), 'give an invite code (code): this computer keeps no pass from trymoga.app');
    assert.equal(await refused(requestOperation(base, 'hub_creator', { code: 'nope' })), 'that invite code does not exist');
    const made = await (await requestOperation(scoped, 'hub_creator', { code: 'MOGA-DI01-CODE' })).json();
    assert.ok(made.ok);
    assert.equal(made.result.creator, true);
    assert.match(made.result.since, /^\d{4}-/);
    const asked = await (await requestOperation(scoped, 'hub_request_public', { name: 'di-price' })).json();
    assert.ok(asked.ok);
    assert.deepEqual([asked.result.name, asked.result.visibility, asked.result.review], ['di-price', 'private', 'pending']);

    // off the Hub and back, then deleted for good; a second delete has nothing left to delete
    assert.deepEqual(await (await requestOperation(scoped, 'hub_unlist', { name: 'di-price' })).json(), {
      ok: true,
      result: { name: 'di-price', listed: false },
    });
    assert.deepEqual(await (await plain(base, 'hub_relist', { name: 'di-price' })).json(), { ok: true, result: { name: 'di-price', listed: true } });
    assert.deepEqual(await (await requestOperation(base, 'hub_delete', { name: 'di-price' })).json(), {
      ok: true,
      result: { name: 'di-price', deleted: true, versions: 1 },
    });
    assert.match(await refused(plain(scoped, 'hub_delete', { name: 'di-price' })), /di-price/);
    assert.deepEqual((await (await requestOperation(scoped, 'hub_mine', {})).json()).ok, true);

    // input the schema does not take
    assert.match(await refused(plain(base, 'hub_unlist', {})), /name/);
    assert.match(await refused(plain(base, 'hub_relist', { name: 'di-price', as: 'someone' })), /as/);
    assert.match(await refused(plain(base, 'hub_cover', { name: 'di-price', reset: 'yes' })), /reset/);
  } finally {
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
