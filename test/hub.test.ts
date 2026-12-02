// MOGA Hub (hub/worker.ts) and the operations that use it (ops/hub.ts), against the Worker running in this process on
// an in-memory SQLite database (D1's dialect) and an in-memory bucket. No network beyond this computer, no browser.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { compareVersions, type Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { tmpProject } from './helpers.ts';

const bucket = r2();
const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'secret' };
const { server, pending, url: base } = await serve(env);
process.env.MOGA_HUB_URL = base;
process.env.MOGA_HUB_TOKEN = 'secret';
after(() => server.close());

const author = createContext(tmpProject());
const user = createContext(tmpProject());
const run = (ctx: typeof author, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);

function writeTile(dir: string, label: string) {
  const d = path.join(dir, 'components', 'price-tag');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(
    path.join(d, 'component.js'),
    `export default class extends HTMLElement {\n  renderAt(t, props) {\n    this.textContent = '${label} ' + props.value;\n  }\n}\n`,
  );
  fs.writeFileSync(
    path.join(d, 'schema.json'),
    JSON.stringify({ title: 'Price tag', description: 'A price that counts up', properties: { value: { type: 'number', default: 9 } } }),
  );
}

test('versions sort as semver', () => {
  assert.deepEqual(['1.10.0', '1.2.0', '1.2.0-beta', '0.9.9'].sort(compareVersions), ['0.9.9', '1.2.0-beta', '1.2.0', '1.10.0']);
});

test('hub_publish lists a component at once; anyone can find it', async () => {
  writeTile(author.project.dir, 'Now');
  const r = await run(author, 'hub_publish', { tag: 'price-tag', version: '1.0.0', name: '@moga/price-tag', preview: false });
  assert.equal(r.latest, '1.0.0');
  assert.ok(bucket.keys().includes(`blobs/${r.hash}.mogapkg`));
  const again = await run(author, 'hub_publish', { tag: 'price-tag', version: '1.0.0', name: '@moga/price-tag', preview: false });
  assert.equal(again.already, true, 'the same content again is not an error');
  const found = await run(user, 'hub_search', { query: 'counts up' });
  assert.equal(found.packages.length, 1);
  assert.equal(found.packages[0].name, '@moga/price-tag');
  assert.equal(found.packages[0].title, 'Price tag');
  assert.equal((await run(user, 'hub_search', { query: 'nothing like this' })).packages.length, 0);
});

test('a version cannot be published twice with other content, and writing needs the token', async () => {
  writeTile(author.project.dir, 'Changed');
  await assert.rejects(
    run(author, 'hub_publish', { tag: 'price-tag', version: '1.0.0', name: '@moga/price-tag', preview: false }),
    /already published with other content/,
  );
  const res = await fetch(`${base}/v1/packages`, { method: 'POST', body: 'x' });
  assert.equal(res.status, 401);
});

test('hub_import brings the newest version in; hub_outdated sees a newer one and a take-down', async () => {
  const r = await run(user, 'hub_import', { name: '@moga/price-tag' });
  assert.equal(r.version, '1.0.0');
  assert.match(fs.readFileSync(path.join(user.project.dir, 'components/price-tag/component.js'), 'utf8'), /Now/);
  await Promise.all(pending);
  assert.equal((await run(user, 'hub_info', { name: '@moga/price-tag' })).imports, 1);
  assert.deepEqual((await run(user, 'hub_search', {})).packages[0].imported, { tag: 'price-tag', version: '1.0.0' });
  assert.deepEqual(await run(user, 'hub_outdated'), []);

  await run(author, 'hub_publish', { tag: 'price-tag', version: '1.1.0', name: '@moga/price-tag', preview: false });
  assert.deepEqual(await run(user, 'hub_outdated'), [{ tag: 'price-tag', name: '@moga/price-tag', version: '1.0.0', latest: '1.1.0', modified: false }]);
  const up = await run(user, 'hub_import', { name: '@moga/price-tag' });
  assert.deepEqual(up.replaced, { version: '1.0.0', modified: false });

  await run(author, 'hub_yank', { name: '@moga/price-tag@1.1.0', reason: 'draws the wrong price' });
  const info = await run(user, 'hub_info', { name: '@moga/price-tag' });
  assert.equal(info.version, '1.0.0', 'the newest listed version is the latest again');
  assert.equal(info.versions[0].state, 'yanked');
  const [o] = await run(user, 'hub_outdated');
  assert.equal(o.takenDown, 'draws the wrong price');
  assert.match(fs.readFileSync(path.join(user.project.dir, 'components/price-tag/component.js'), 'utf8'), /Changed/, 'the copy here is untouched');
  await assert.rejects(run(createContext(tmpProject()), 'hub_import', { name: '@moga/price-tag@1.1.0' }), /taken down: draws the wrong price/);
});

test('a package that does not read whole is refused by the Hub too', async () => {
  const res = await fetch(`${base}/v1/packages`, { method: 'POST', body: 'not a zip', headers: { authorization: 'Bearer secret' } });
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { error: string }).error, /not a zip/);
});

test('being offline is a plain error, not a crash', async () => {
  process.env.MOGA_HUB_URL = 'http://127.0.0.1:9';
  try {
    await assert.rejects(run(user, 'hub_search', {}), /unreachable \(offline\?\)/);
  } finally {
    process.env.MOGA_HUB_URL = base;
  }
});
