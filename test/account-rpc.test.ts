// hub_sign_in, hub_sign_in_check, hub_me, hub_profile, hub_update, read_picture and hub_sign_out over HTTP and the
// Studio's Hono client, the calls Settings › 账号 and the web version's sign-in make: the session is the computer's,
// whichever project the URL names, while a picture's path and the copy hub_update publishes are the project's of the
// request URL; refusals keep their messages, and input the schema does not take is refused before anything is sent.
// Against the Hub in this process and a stand-in for WorkOS (hub/local.ts): no network beyond this computer.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { d1, fakeWorkos, r2, serve } from '../hub/local.ts';
import { requestOperation } from '../studio/operation-client.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const workos = await fakeWorkos({ id: 'user_di', email: 'di@example.com', first_name: 'Di' });
after(() => workos.server.close());
process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
delete process.env.MOGA_HUB_TOKEN;
const hub = await serve({ DB: d1(), BLOBS: r2(), WORKOS_CLIENT_ID: 'client_test', WORKOS_API: workos.url });
process.env.MOGA_HUB_URL = hub.url;
after(() => hub.server.close());

/** A project component the Hub takes: a price that says label. */
function writeTile(dir: string, label: string) {
  const d = path.join(dir, 'components', 'price-tag');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(
    path.join(d, 'component.js'),
    `export default class extends HTMLElement {\n  renderAt(t, props) {\n    this.textContent = '${label} ' + props.value;\n  }\n}\n`,
  );
  fs.writeFileSync(
    path.join(d, 'schema.json'),
    JSON.stringify({ title: 'Price tag', description: 'A price', properties: { value: { type: 'number', default: 9 } } }),
  );
}

test('Settings › 账号 signs in, reads and changes the account, publishes again and signs out through HTTP and Hono', async () => {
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
  try {
    // nobody is signed in on this computer: the same answer from every project, and what needs a session says so
    assert.deepEqual(await (await requestOperation(base, 'hub_me', {})).json(), { ok: true, result: { user: null } });
    assert.deepEqual(await (await plain(scoped, 'hub_me')).json(), { ok: true, result: { user: null } });
    const anon = await (await requestOperation(scoped, 'hub_profile', { name: 'Dee' })).json();
    assert.deepEqual([anon.ok, !anon.ok && anon.error], [false, 'sign in first (hub_sign_in)']);
    assert.deepEqual(await (await requestOperation(base, 'hub_sign_out', {})).json(), { ok: true, result: { signedOut: false } });

    // a code to confirm in the browser: pending on the first ask, the person on the next, whichever client asks
    const started = await (await requestOperation(scoped, 'hub_sign_in', {})).json();
    assert.ok(started.ok && 'device_code' in started.result);
    const s = started.result;
    assert.match(s.user_code, /^MOGA-\d{4}$/);
    assert.equal(s.verification_uri_complete, `https://example.com/activate?code=${s.device_code}`);
    assert.deepEqual(await (await requestOperation(scoped, 'hub_sign_in_check', { device_code: s.device_code })).json(), {
      ok: true,
      result: { pending: true },
    });
    const done = await (await plain(base, 'hub_sign_in_check', { device_code: s.device_code })).json();
    assert.ok(done.ok);
    assert.deepEqual([done.result.user.id, done.result.user.name], ['user_di', 'Di']);
    const missing = await (await requestOperation(base, 'hub_sign_in_check', {})).json();
    assert.deepEqual([missing.ok, !missing.ok && missing.error], [false, 'device_code is missing (or code and code_verifier)']);
    // a browser signing itself in gets the sign-in page and a verifier instead of a code
    const away = await (await requestOperation(base, 'hub_sign_in', { redirect_uri: 'https://app.trymoga.app/', state: 'st' })).json();
    assert.ok(away.ok && 'url' in away.result);
    assert.equal(new URL(away.result.url).pathname, '/v1/auth/authorize');
    assert.match(away.result.code_verifier, /^[0-9a-f]{64}$/);

    // signed in: who it is, and the name shown on one's packages changed through each client
    const me = await (await requestOperation(scoped, 'hub_me', {})).json();
    assert.deepEqual(me.ok && me.result.user?.id, 'user_di');
    const named = await (await requestOperation(scoped, 'hub_profile', { name: 'Dee' })).json();
    assert.deepEqual(named.ok && [named.result.id, named.result.name], ['user_di', 'Dee']);
    assert.equal((await (await plain(base, 'hub_me')).json()).result.user.name, 'Dee');

    // a dropped picture is read in the project the URL names; anything else is refused by name
    const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(24, 1)]);
    fs.writeFileSync(path.join(other.project.dir, 'drop.png'), png);
    fs.writeFileSync(path.join(other.project.dir, 'drop.txt'), 'words');
    const read = await (await requestOperation(scoped, 'read_picture', { path: 'drop.png' })).json();
    assert.deepEqual(read, { ok: true, result: { type: 'png', size: png.length, data: png.toString('base64') } });
    const words = await (await plain(scoped, 'read_picture', { path: 'drop.txt' })).json();
    assert.deepEqual(words, { ok: false, error: 'drop.txt is not a PNG, JPEG or WebP picture', ref: words.ref });
    const elsewhere = await (await requestOperation(base, 'read_picture', { path: 'drop.png' })).json();
    assert.ok(!elsewhere.ok);
    assert.match(elsewhere.error, /ENOENT/);
    const pathless = await (await plain(scoped, 'read_picture', {})).json();
    assert.ok(!pathless.ok);
    assert.match(pathless.error, /path/);

    // the next version comes from the copy in the project the URL names, and only when it changed
    writeTile(other.project.dir, 'Di');
    await registry.run('hub_publish', { tag: 'price-tag', version: '1.0.0', name: 'di-price', preview: false }, other);
    const same = await (await requestOperation(scoped, 'hub_update', { name: 'di-price', preview: false })).json();
    assert.deepEqual([same.ok, !same.ok && same.error], [false, 'price-tag has not changed since di-price@1.0.0']);
    const notHere = await (await requestOperation(base, 'hub_update', { name: 'di-price', preview: false })).json();
    assert.ok(!notHere.ok);
    assert.match(notHere.error, /price-tag/);
    writeTile(other.project.dir, 'Di 2');
    const up = await (await requestOperation(scoped, 'hub_update', { name: 'di-price', preview: false })).json();
    assert.ok(up.ok);
    assert.deepEqual([up.result.name, up.result.version, up.result.previous], ['di-price', '1.0.1', '1.0.0']);
    assert.match(up.result.file, /di-price-1\.0\.1\.mogapkg$/);
    const as = await (await plain(scoped, 'hub_update', { name: 'di-price', as: 'someone' })).json();
    assert.ok(!as.ok);
    assert.match(as.error, /as/);

    // signing out ends the session for every project
    assert.deepEqual(await (await plain(scoped, 'hub_sign_out', {})).json(), { ok: true, result: { signedOut: true } });
    assert.deepEqual(await (await requestOperation(base, 'hub_me', {})).json(), { ok: true, result: { user: null } });
  } finally {
    srv.close();
    await Promise.all([ctx.renderer.close(), other.renderer.close()]);
  }
});
