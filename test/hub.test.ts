// MOGA Hub (hub/worker.ts) and the operations that use it (ops/hub.ts), against the Worker running in this process on
// an in-memory SQLite database (D1's dialect) and an in-memory bucket. No network beyond this computer, no browser.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { compareVersions, dayOf, type Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { publish as hubPublish } from '../ops/hub.ts';
import { placeholderOf } from '../ops/placeholder.ts';
import { splitMedia } from '../ops/package-format.ts';
import { downloadEvents, type Download } from '../ops/download.ts';
import { unzipSync, zipSync } from 'fflate';
import { PNG } from 'pngjs';
import { thumbHashToRGBA } from 'thumbhash';
import { backfill, MISSING, type CoverRow, type VersionRow } from '../scripts/hub-placeholders.ts';
import { backfillItems, MISSING_ITEMS, type ItemsRow } from '../scripts/hub-items.ts';
import { coversOf, uncovered, type CoverRow as ItemCoverRow } from '../scripts/hub-item-covers.ts';
import { setItemCover } from '../ops/hub-covers.ts';
import { fit } from '../ops/item-covers.ts';
import { tmpProject } from './helpers.ts';

// WorkOS, as far as signing in goes: a code that is confirmed on the second ask, for whoever's code it is
const people: Record<string, { id: string; email: string; first_name: string; last_name: string; profile_picture_url: string }> = {
  'code-ana': { id: 'user_ana', email: 'ana@example.com', first_name: 'Ana', last_name: 'Lima', profile_picture_url: 'https://example.com/ana.png' },
  'code-bo': { id: 'user_bo', email: 'bo@example.com', first_name: 'Bo', last_name: '', profile_picture_url: '' },
  'code-cy': { id: 'user_cy', email: 'cy@example.com', first_name: 'Cy', last_name: '', profile_picture_url: '' },
  'code-cy2': { id: 'user_cy', email: 'cy@example.com', first_name: 'Cy', last_name: '', profile_picture_url: '' },
  'code-ana2': { id: 'user_ana', email: 'ana@example.com', first_name: 'Ana', last_name: 'Lima', profile_picture_url: '' },
  'code-bo2': { id: 'user_bo', email: 'bo@example.com', first_name: 'Bo', last_name: '', profile_picture_url: '' },
};
const asked = new Map<string, number>();
let nextCode = 'code-ana';
const fakeWorkos = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const b = JSON.parse(body || '{}');
  res.setHeader('content-type', 'application/json');
  if (b.client_id !== 'client_test') return res.writeHead(400).end(JSON.stringify({ error: 'invalid_client' }));
  if (req.url === '/user_management/authorize/device')
    return res.end(
      JSON.stringify({
        device_code: nextCode,
        user_code: 'ABCD-EFGH',
        verification_uri: 'https://auth.example/activate',
        verification_uri_complete: 'https://auth.example/activate?code=ABCD-EFGH',
        interval: 0,
        expires_in: 60,
      }),
    );
  const n = (asked.get(b.device_code) ?? 0) + 1;
  asked.set(b.device_code, n);
  if (n < 2) return res.writeHead(400).end(JSON.stringify({ error: 'authorization_pending' }));
  res.end(JSON.stringify({ user: people[b.device_code], access_token: 'x', refresh_token: 'y' }));
});
await new Promise<void>((r) => fakeWorkos.listen(0, '127.0.0.1', r));
after(() => fakeWorkos.close());
process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));

const bucket = r2();
const env: Env = {
  DB: d1(),
  BLOBS: bucket,
  HUB_ADMIN_TOKEN: 'secret',
  WORKOS_CLIENT_ID: 'client_test',
  WORKOS_API: `http://127.0.0.1:${(fakeWorkos.address() as { port: number }).port}`,
};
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

test('a package downloads in ranges: the rest of a cut download, counted once; hub_import reports progress', async () => {
  const info = await run(user, 'hub_info', { name: '@moga/price-tag' });
  const v = info.versions.find((x: { version: string }) => x.version === '1.0.0');
  await Promise.all(pending);
  const before = (await run(user, 'hub_info', { name: '@moga/price-tag' })).imports;
  const url = `${base}/v1/blobs/${v.hash}`;
  // from an address that has not downloaded it today
  const ip = { 'cf-connecting-ip': '198.51.100.20' };
  const whole = await fetch(url, { headers: ip });
  assert.equal(whole.headers.get('accept-ranges'), 'bytes');
  assert.equal(whole.headers.get('etag'), `"${v.hash}"`);
  const all = new Uint8Array(await whole.arrayBuffer());
  assert.equal(all.length, v.size);
  const rest = await fetch(url, { headers: { ...ip, range: 'bytes=100-', 'if-range': `"${v.hash}"` } });
  assert.equal(rest.status, 206);
  assert.equal(rest.headers.get('content-range'), `bytes 100-${v.size - 1}/${v.size}`);
  assert.deepEqual(new Uint8Array(await rest.arrayBuffer()), all.subarray(100));
  assert.equal((await fetch(url, { headers: { range: `bytes=${v.size}-` } })).status, 416);
  await Promise.all(pending);
  assert.equal((await run(user, 'hub_info', { name: '@moga/price-tag' })).imports, before + 1, 'the rest of a download is not another import');
  // the rest of it from another address (the connection changed mid-download) is not one either
  assert.equal((await fetch(url, { headers: { 'cf-connecting-ip': '198.51.100.21', range: 'bytes=100-' } })).status, 206);
  await Promise.all(pending);
  assert.equal((await run(user, 'hub_info', { name: '@moga/price-tag' })).imports, before + 1);

  const heard: { done: number; total: number | null; message: string }[] = [];
  const fresh = createContext(tmpProject());
  fresh.progress = (p) => heard.push(p);
  await run(fresh, 'hub_import', { name: '@moga/price-tag@1.0.0' });
  assert.deepEqual(heard.at(-1), { done: v.size, total: v.size, message: heard.at(-1)!.message });
  const [d] = await run(fresh, 'downloads');
  assert.equal(d.label, '@moga/price-tag@1.0.0');
  assert.equal(d.status, 'done');
  assert.ok(!(await run(user, 'downloads')).some((x: { id: string }) => x.id === d.id), 'another project does not see it');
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

/** Signs in as whoever's code comes next, the way the Studio does: start, then ask until confirmed. */
async function signInAs(code: string) {
  nextCode = code;
  const s = await run(user, 'hub_sign_in');
  assert.equal(s.user_code, 'ABCD-EFGH');
  assert.deepEqual(await run(user, 'hub_sign_in_check', { device_code: s.device_code }), { pending: true });
  return (await run(user, 'hub_sign_in_check', { device_code: s.device_code })).user;
}

test('people sign in to publish; a name is theirs; the card shows who made it and how many projects took it', async () => {
  delete process.env.MOGA_HUB_TOKEN;
  try {
    assert.deepEqual(await run(user, 'hub_me'), { user: null });
    writeTile(author.project.dir, 'Ana');
    await assert.rejects(run(author, 'hub_publish', { tag: 'price-tag', version: '1.0.0', name: 'ana-price', preview: false }), /sign in first/);

    const ana = await signInAs('code-ana');
    assert.equal(ana.name, 'Ana Lima', 'the name the sign-in brought');
    assert.equal((await run(user, 'hub_me')).user.id, 'user_ana');
    await assert.rejects(run(author, 'hub_publish', { tag: 'price-tag', version: '1.0.0', name: '@moga/ana', preview: false }), /MOGA's own/);
    await run(author, 'hub_publish', { tag: 'price-tag', version: '1.0.0', name: 'ana-price', preview: false });
    await run(user, 'hub_profile', { name: 'Ana L.' });
    let card = (await run(user, 'hub_info', { name: 'ana-price' })) as { publisher: { name: string; avatar: string } };
    assert.deepEqual(card.publisher, { name: 'Ana L.', avatar: 'https://example.com/ana.png' });

    // a picture of their own replaces the one from the sign-in
    const png = path.join(author.project.dir, 'me.png');
    fs.writeFileSync(png, Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'));
    await run(author, 'hub_profile', { avatar: 'me.png' });
    card = await run(user, 'hub_info', { name: 'ana-price' });
    assert.match(card.publisher.avatar, /\/v1\/avatars\/user_ana\?v=/);
    assert.equal((await fetch(card.publisher.avatar)).headers.get('content-type'), 'image/png');

    // two projects on this computer import it, one of them twice: one download (one IP, one day), two projects
    const other = createContext(tmpProject());
    await run(user, 'hub_import', { name: 'ana-price', as: 'ana-tag' });
    await run(other, 'hub_import', { name: 'ana-price' });
    await run(other, 'hub_import', { name: 'ana-price', replace: true, as: 'price-tag-2' });
    await Promise.all(pending);
    const [mine] = (await run(user, 'hub_mine')).packages;
    assert.equal(mine.name, 'ana-price');
    assert.equal(mine.imports, 1);
    assert.equal(mine.projects, 2);

    // someone else can neither publish under that name nor take it down
    await run(user, 'hub_sign_out');
    assert.deepEqual(await run(user, 'hub_me'), { user: null });
    await signInAs('code-bo');
    await assert.rejects(run(author, 'hub_publish', { tag: 'price-tag', version: '2.0.0', name: 'ana-price', preview: false }), /belongs to someone else/);
    await assert.rejects(run(user, 'hub_yank', { name: 'ana-price@1.0.0', reason: 'mine now' }), /belongs to someone else/);
    assert.deepEqual((await run(user, 'hub_mine')).packages, []);
    await run(user, 'hub_sign_out');
  } finally {
    process.env.MOGA_HUB_TOKEN = 'secret';
  }
});

test('publishers manage their own packages: a next version, off and back on the Hub, deleted', async () => {
  delete process.env.MOGA_HUB_TOKEN;
  try {
    const mine = createContext(tmpProject());
    const other = createContext(tmpProject());
    writeTile(mine.project.dir, 'Cy');
    await signInAs('code-cy');
    await run(mine, 'hub_publish', { tag: 'price-tag', version: '1.0.0', name: 'cy-price', preview: false });
    await run(other, 'hub_import', { name: 'cy-price' });
    const copy = fs.readFileSync(path.join(other.project.dir, 'components', 'price-tag', 'component.js'), 'utf8');

    // an update is the next patch, from this project's copy, and only when it changed
    await assert.rejects(run(mine, 'hub_update', { name: 'cy-price', preview: false }), /has not changed since cy-price@1\.0\.0/);
    writeTile(mine.project.dir, 'Cy v2');
    const up = await run(mine, 'hub_update', { name: 'cy-price', preview: false });
    assert.equal(up.version, '1.0.1');
    assert.equal(up.previous, '1.0.0');
    let [card] = (await run(mine, 'hub_mine')).packages;
    assert.equal(card.version, '1.0.1');
    assert.equal(card.local, true);
    // what was imported before stays as it was
    assert.equal(fs.readFileSync(path.join(other.project.dir, 'components', 'price-tag', 'component.js'), 'utf8'), copy);
    assert.equal((await run(other, 'hub_outdated'))[0].latest, '1.0.1');

    // listed once MOGA lists it (hub/review.ts; requests from Marketplace creators: test/hub-review.test.ts)
    await fetch(`${base}/v1/admin/reviews`, { method: 'POST', headers: { authorization: 'Bearer secret' }, body: JSON.stringify({ approve: ['cy-price'] }) });
    // off the Hub: out of search, no downloads, still in 我的; back on: as before
    await run(mine, 'hub_unlist', { name: 'cy-price' });
    assert.ok(!(await run(other, 'hub_search', { query: 'cy-price' })).packages.length);
    await assert.rejects(run(createContext(tmpProject()), 'hub_import', { name: 'cy-price' }), /took it off/);
    [card] = (await run(mine, 'hub_mine')).packages;
    assert.equal(card.listed, false);
    await run(mine, 'hub_relist', { name: 'cy-price' });
    assert.equal((await run(other, 'hub_search', { query: 'cy-price' })).packages[0].listed, true);

    // nobody else may take it off or delete it
    await run(mine, 'hub_sign_out');
    await signInAs('code-bo2');
    await assert.rejects(run(mine, 'hub_unlist', { name: 'cy-price' }), /belongs to someone else/);
    await assert.rejects(run(mine, 'hub_delete', { name: 'cy-price' }), /belongs to someone else/);
    await run(mine, 'hub_sign_out');

    // deleted: gone from the Hub with its files; the imported copy is the project's own
    await signInAs('code-cy2');
    const hashes = (await run(other, 'hub_info', { name: 'cy-price' })).versions.map((v: { hash: string }) => v.hash);
    assert.deepEqual(await run(mine, 'hub_delete', { name: 'cy-price' }), { name: 'cy-price', deleted: true, versions: 2 });
    await assert.rejects(run(other, 'hub_info', { name: 'cy-price' }), /no package cy-price/);
    assert.ok(!bucket.keys().some((k) => hashes.some((h: string) => k.includes(h))));
    assert.equal(fs.readFileSync(path.join(other.project.dir, 'components', 'price-tag', 'component.js'), 'utf8'), copy);
    assert.deepEqual((await run(mine, 'hub_mine')).packages, []);
    await run(mine, 'hub_sign_out');
  } finally {
    process.env.MOGA_HUB_TOKEN = 'secret';
  }
});

test('a library folder goes to the Hub as a bundle: its card counts what it holds, and it imports whole', async () => {
  const kit = createContext(tmpProject());
  writeTile(kit.project.dir, 'Kit');
  fs.mkdirSync(path.join(kit.project.dir, 'skills', 'price-kit'), { recursive: true });
  fs.writeFileSync(path.join(kit.project.dir, 'skills', 'price-kit', 'SKILL.md'), '---\nname: price-kit\ndescription: Prices\n---\nUse price-tag.\n');
  await run(kit, 'move_to_folder', {
    folder: 'prices',
    items: [
      { kind: 'component', name: 'price-tag' },
      { kind: 'skill', name: 'price-kit' },
    ],
  });
  const r = await run(kit, 'hub_publish', { folder: 'prices', version: '1.0.0', name: 'price-kit', preview: false });
  assert.equal(r.version, '1.0.0');
  const [card] = (await run(user, 'hub_search', { query: 'price-kit' })).packages;
  assert.equal(card.kind, 'bundle');
  assert.deepEqual(card.contents, { component: 1, skill: 1 });
  assert.equal(card.folder, 'prices');

  const other = createContext(tmpProject());
  const got = await run(other, 'hub_import', { name: 'price-kit' });
  assert.deepEqual(got.added.sort(), ['component:price-tag', 'skill:price-kit']);
  assert.deepEqual((await run(other, 'hub_search', { query: 'price-kit' })).packages[0].imported, { tag: 'prices', version: '1.0.0' });

  // a next version from the same folder; the copy imported before stays as it was, and hub_outdated says so
  await assert.rejects(run(kit, 'hub_update', { name: 'price-kit', preview: false }), /folder prices has not changed/);
  writeTile(kit.project.dir, 'Kit 2');
  assert.equal((await run(kit, 'hub_update', { name: 'price-kit', preview: false })).version, '1.0.1');
  assert.match(fs.readFileSync(path.join(other.project.dir, 'components/price-tag/component.js'), 'utf8'), /'Kit '/);
  const [o] = await run(other, 'hub_outdated');
  assert.deepEqual([o.name, o.latest, o.bundle, o.tag], ['price-kit', '1.0.1', true, 'prices']);
  // a name stays one kind
  await assert.rejects(run(kit, 'hub_publish', { tag: 'price-tag', version: '9.0.0', name: 'price-kit', preview: false }), /is a bundle/);
});

test("a bundle's video goes to the Hub in pieces apart from the package; importing fetches and checks them", async () => {
  const kit = createContext(tmpProject());
  const clip = crypto.randomBytes(32 * 1024 * 1024 + 4096);
  fs.mkdirSync(path.join(kit.project.dir, 'media'), { recursive: true });
  fs.writeFileSync(path.join(kit.project.dir, 'media', 'city.mp4'), clip);
  await run(kit, 'move_to_folder', { folder: 'footage', items: [{ kind: 'media', name: 'media/city.mp4' }] });
  const r = await run(kit, 'hub_publish', { folder: 'footage', version: '1.0.0', name: 'city-footage', preview: false });
  // the package on the Hub is small; the video is two pieces, kept while the version is listed
  const blob = bucket.keys().find((k) => k === `blobs/${r.hash}.mogapkg`)!;
  assert.ok(((await bucket.get(blob))?.size ?? Infinity) < 10_000);
  const pieces = (await env.DB.prepare(`SELECT hash FROM package_chunks WHERE package = ?`).bind(r.hash).all<{ hash: string }>()).results!.map((x) => x.hash);
  assert.equal(pieces.length, 2);
  for (const h of pieces) assert.ok(bucket.keys().includes(`chunks/${h.slice(7)}`));
  assert.equal((await fetch(`${base}/v1/chunks/${pieces[0]}?package=${r.hash}`)).status, 200);
  assert.equal((await fetch(`${base}/v1/chunks/${pieces[0]}?package=sha256-${'0'.repeat(64)}`)).status, 404);

  const other = createContext(tmpProject());
  // told as one download (hub:<name>): the package and its pieces together, only forward, to the whole
  const told: Download[] = [];
  const hear = (d: Download) => d.url === 'hub:city-footage' && told.push(d);
  downloadEvents.on('download', hear);
  const got = await run(other, 'hub_import', { name: 'city-footage' });
  downloadEvents.off('download', hear);
  assert.deepEqual(got.added, ['media:city.mp4']);
  const size = clip.length + ((await bucket.get(blob))?.size ?? 0);
  assert.ok(told.every((d, i) => d.id === told[0]!.id && (d.total ?? size) === size && d.received >= (told[i - 1]?.received ?? 0)));
  assert.deepEqual([told.length > 2, told.at(-1)!.status, told.at(-1)!.received], [true, 'done', size]);
  assert.ok(fs.readFileSync(path.join(other.project.dir, 'media', 'city.mp4')).equals(clip));

  // opened as a project from the market's link, it opens with the slim package; the video comes after (fetch_media)
  const link = `${base}/v1/blobs/${r.hash}`;
  const slim = new Uint8Array(await (await fetch(link)).arrayBuffer());
  const opened = await run(other, 'open_pack', { data: Buffer.from(slim).toString('base64'), url: link });
  assert.equal(opened.later, 1);
  assert.ok(!fs.existsSync(path.join(opened.dir, 'media', 'city.mp4')));
  const there = createContext(opened.dir);
  assert.deepEqual(await run(there, 'fetch_media', { list: true }), [{ path: 'media/city.mp4', size: clip.length, kind: 'video' }]);
  assert.deepEqual(await run(there, 'fetch_media', {}), [{ kind: 'video', name: 'city.mp4', path: 'media/city.mp4' }]);
  assert.ok(fs.readFileSync(path.join(opened.dir, 'media', 'city.mp4')).equals(clip));
  // without where it came from, the slim copy cannot bring its video
  await assert.rejects(run(other, 'open_pack', { data: Buffer.from(slim).toString('base64') }), /Hub copy/);

  // a package that lists pieces the Hub lacks is refused, saying which
  const fake = crypto.randomBytes(4096);
  fs.writeFileSync(path.join(kit.project.dir, 'media', 'city.mp4'), fake);
  const packed = new Uint8Array(
    fs.readFileSync((await run(kit, 'pack_folder', { folder: 'footage', version: '1.0.1', name: 'city-footage', preview: false })).file),
  );
  const res = await fetch(`${base}/v1/packages`, {
    method: 'POST',
    body: splitMedia(packed).bytes as unknown as BodyInit,
    headers: { authorization: 'Bearer secret', 'content-type': 'application/zip' },
  });
  assert.equal(res.status, 409);
  assert.deepEqual(((await res.json()) as { missing: string[] }).missing, ['sha256-' + crypto.createHash('sha256').update(fake).digest('hex')]);

  // once it is off the Hub, its pieces are not handed out
  await run(kit, 'hub_unlist', { name: 'city-footage' });
  assert.equal((await fetch(`${base}/v1/chunks/${pieces[0]}?package=${r.hash}`)).status, 404);
});

test("hub_items lists what packages hold one by one, a bundle's items too; hub_import items brings one in alone", async () => {
  const kit = createContext(tmpProject());
  writeTile(kit.project.dir, 'Items');
  fs.mkdirSync(path.join(kit.project.dir, 'skills', 'tag-guide'), { recursive: true });
  fs.writeFileSync(
    path.join(kit.project.dir, 'skills', 'tag-guide', 'SKILL.md'),
    '---\nname: tag-guide\ndescription: How to set prices on a card\n---\nUse price-tag.\n',
  );
  await run(kit, 'put_token', { ref: '{shop.gap}', type: 'dimension', value: '24px', description: 'space between tags' });
  await run(kit, 'move_to_folder', {
    folder: 'shop',
    items: [
      { kind: 'component', name: 'price-tag' },
      { kind: 'skill', name: 'tag-guide' },
      { kind: 'token', name: 'shop.gap' },
    ],
  });
  await run(kit, 'hub_publish', { folder: 'shop', version: '1.0.0', name: 'shop-kit', preview: false, license: 'CC-BY-4.0' });

  const all = (await run(user, 'hub_items', { query: 'shop-kit' })).items;
  assert.deepEqual(
    all.map((i: any) => `${i.kind}:${i.name}`),
    ['component:price-tag', 'skill:tag-guide', 'token:shop.gap'],
  );
  const [tile, guide, gap] = all;
  assert.equal(tile.title, 'Price tag');
  assert.equal(guide.description, 'How to set prices on a card');
  assert.equal(gap.description, 'space between tags');
  assert.equal(tile.whole, false);
  assert.equal(tile.package.name, 'shop-kit');
  assert.equal(tile.package.license, 'CC-BY-4.0');
  assert.equal(tile.import, 'shop-kit --items component:price-tag');
  // narrowed to a kind, words matching the item itself
  const skills = (await run(user, 'hub_items', { kind: 'skill', query: 'prices on a card' })).items;
  assert.deepEqual(
    skills.map((i: any) => `${i.package.name} ${i.name}`),
    ['shop-kit tag-guide'],
  );
  // a component package is one item, the whole package
  const whole = (await run(user, 'hub_items', { kind: 'component' })).items.filter((i: any) => i.whole);
  assert.ok(whole.length && whole.every((i: any) => i.package.kind === 'component' && i.name === i.package.tag));
  await assert.rejects(run(user, 'hub_items', { kind: 'video' }), /kind|enum|one of/);
  // packages alone, narrowed to bundles
  const bundles = (await run(user, 'hub_search', { kind: 'bundle' })).packages;
  assert.ok(bundles.some((c: any) => c.name === 'shop-kit') && bundles.every((c: any) => c.kind === 'bundle'));
  // the package's details list them too
  assert.deepEqual(
    (await run(user, 'hub_info', { name: 'shop-kit' })).items.map((i: any) => i.name),
    ['price-tag', 'tag-guide', 'shop.gap'],
  );

  // one item alone: only the skill, marked imported; the component it names is related, not brought in
  const p = createContext(tmpProject());
  const got = await run(p, 'hub_import', { name: 'shop-kit', items: ['tag-guide'] });
  assert.deepEqual(got.added, ['skill:tag-guide']);
  assert.deepEqual(got.related, ['component:price-tag']);
  assert.equal(got.license, 'CC-BY-4.0');
  assert.ok(!fs.existsSync(path.join(p.project.dir, 'components', 'price-tag')));
  assert.deepEqual(
    (await run(p, 'hub_items', { query: 'shop-kit' })).items.map((i: any) => !!i.imported),
    [false, true, false],
  );
});

test('the items backfill lists what versions published before items hold', async () => {
  const rows = (await env.DB.prepare(`SELECT name, version, hash FROM versions WHERE name = 'shop-kit'`).all<ItemsRow>()).results;
  await env.DB.prepare(`UPDATE versions SET items = NULL WHERE name = 'shop-kit'`).run();
  assert.equal((await run(user, 'hub_items', { query: 'shop-kit' })).items.length, 0, 'none listed without');
  assert.ok((await env.DB.prepare(MISSING_ITEMS).all<ItemsRow>()).results.some((r) => r.name === 'shop-kit'));
  const sql = await backfillItems(rows, async (h) => {
    const o = await bucket.get(`blobs/${h}.mogapkg`);
    return o ? new Uint8Array(await o.arrayBuffer()) : null;
  });
  assert.equal(sql.length, 1);
  for (const line of sql) await env.DB.prepare(line).run();
  assert.equal((await run(user, 'hub_items', { query: 'shop-kit' })).items.length, 3);
});

test("a bundle's colour looks and components get covers of their own on the Hub, which the market's item cards show", async () => {
  const kit = createContext(tmpProject());
  const look = (k: number) =>
    ['LUT_3D_SIZE 2', ...Array.from({ length: 8 }, (_, i) => [i & 1, (i >> 1) & 1, (i >> 2) & 1].map((v) => v * k).join(' '))].join('\n') + '\n';
  fs.mkdirSync(path.join(kit.project.dir, 'media', 'luts'), { recursive: true });
  fs.writeFileSync(path.join(kit.project.dir, 'media', 'luts', 'dim.cube'), look(0.6));
  await run(kit, 'put_token', { ref: '{looks.ink}', type: 'color', value: '#c2410c' });
  await run(kit, 'move_to_folder', {
    folder: 'looks',
    items: [
      { kind: 'media', name: 'media/luts/dim.cube' },
      { kind: 'token', name: 'looks.ink' },
    ],
  });
  // published with covers: the look's is made at once (the scene, its right half dimmed)
  const r = await run(kit, 'hub_publish', { folder: 'looks', version: '1.0.0', name: 'looks-kit' });
  assert.equal(r.item_covers, 1);
  const items = (await run(user, 'hub_items', { query: 'looks-kit' })).items;
  const dim = items.find((i: any) => i.kind === 'lut');
  assert.match(dim.previews.light, new RegExp(`/v1/items/${r.hash}/lut/dim/light\\.png$`));
  assert.ok(dim.placeholders?.light, 'its placeholder beside it');
  const png = PNG.sync.read(Buffer.from(await (await fetch(dim.previews.light)).arrayBuffer()));
  assert.deepEqual([png.width, png.height], [960, 540]);
  const blue = (x: number, y: number) => png.data[(y * 960 + x) * 4 + 2]!;
  assert.ok(blue(900, 20) < blue(60, 20) - 40, 'the sky in the right half through the look, darker');
  // a token says its value, so the market draws a colour as a swatch
  const ink = items.find((i: any) => i.kind === 'token');
  assert.deepEqual([ink.type, ink.value, ink.previews], ['color', '#c2410c', undefined]);
  assert.ok((await run(user, 'hub_info', { name: 'looks-kit' })).items.some((i: any) => i.previews?.light));

  // only a PNG, of an item the version holds, from its publisher
  const tiny = new Uint8Array(PNG.sync.write(Object.assign(new PNG({ width: 2, height: 2 }), { data: Buffer.alloc(16, 200) })));
  await assert.rejects(setItemCover(r.hash, 'lut', 'nope', 'dark', tiny), /has no lut nope/);
  await assert.rejects(setItemCover(r.hash, 'lut', 'dim', 'dark', new Uint8Array([1, 2, 3])), /PNG/);
  const set = await setItemCover(r.hash, 'lut', 'dim', 'dark', tiny);
  assert.deepEqual(Object.keys(set.previews!).sort(), ['dark', 'light']);

  // a bundle published before: the backfill finds what has none and makes it in a scratch project
  await env.DB.prepare(`UPDATE versions SET items = ? WHERE hash = ?`)
    .bind(JSON.stringify(items.map(({ kind, name, title, description }: any) => ({ kind, name, title, description }))), r.hash)
    .run();
  const row = await env.DB.prepare(`SELECT name, version, hash, items FROM versions WHERE hash = ?`).bind(r.hash).first<ItemCoverRow>();
  assert.deepEqual(
    uncovered(row!).map((i) => i.name),
    ['dim'],
  );
  const o = await bucket.get(`blobs/${r.hash}.mogapkg`);
  const warnings: string[] = [];
  const made = await coversOf(new Uint8Array(await o!.arrayBuffer()), uncovered(row!), warnings);
  assert.deepEqual(
    made.map((c) => `${c.kind}:${c.name}:${c.theme}`),
    ['lut:dim:light'],
  );
  assert.deepEqual(warnings, []);

  // a noisy frame over the Hub's 2 MB is halved until it fits
  const noisy = new PNG({ width: 64, height: 36 });
  for (let k = 0; k < noisy.data.length; k++) noisy.data[k] = (k * 7919) % 251;
  const big = new Uint8Array(PNG.sync.write(noisy));
  const small = PNG.sync.read(Buffer.from(fit(big, big.length - 1)));
  assert.deepEqual([small.width, small.height], [32, 18]);
  assert.equal(fit(big), big);
});

test('a publisher chooses the cover on a card, keeps it across versions, and can go back to the packed ones', async () => {
  const ctx = createContext(tmpProject());
  writeTile(ctx.project.dir, 'Cover');
  const png = path.join(ctx.project.dir, 'banner.png');
  fs.writeFileSync(png, Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64, 1)]));
  const r = await run(ctx, 'hub_publish', { tag: 'price-tag', version: '1.0.0', name: 'cover-tag', preview: false, cover: 'banner.png' });
  assert.match(r.cover, /\/v1\/covers\/cover-tag\/[0-9a-f]{32}\.png$/);
  let [card] = (await run(user, 'hub_search', { query: 'cover-tag' })).packages;
  assert.equal(card.cover, true);
  assert.equal(card.previews.light, r.cover);
  assert.equal(card.previews.dark, r.cover);
  const got = await fetch(r.cover);
  assert.equal(got.headers.get('content-type'), 'image/png');
  assert.match(got.headers.get('cache-control') ?? '', /immutable/);

  // not a picture, too big
  fs.writeFileSync(path.join(ctx.project.dir, 'clip.mp4'), 'not a picture');
  await assert.rejects(run(ctx, 'hub_cover', { name: 'cover-tag', image: 'clip.mp4' }), /PNG, JPEG or WebP/);
  await assert.rejects(run(ctx, 'hub_cover', { name: 'cover-tag', image_data: Buffer.alloc(3 * 1024 * 1024).toString('base64') }), /at most 2 MB/);

  // a new picture replaces the old one (gone from the bucket); a new version keeps it; reset goes back
  const jpg = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.alloc(32, 2)]).toString('base64');
  const next = await run(ctx, 'hub_cover', { name: 'cover-tag', image_data: jpg });
  assert.match(next.cover, /\.jpeg$/);
  assert.ok(!bucket.keys().includes(r.cover.split('/v1/')[1]));
  writeTile(ctx.project.dir, 'Cover 2');
  await run(ctx, 'hub_update', { name: 'cover-tag', preview: false });
  [card] = (await run(user, 'hub_search', { query: 'cover-tag' })).packages;
  assert.equal(card.previews.light, next.cover);
  assert.deepEqual(await run(ctx, 'hub_cover', { name: 'cover-tag', reset: true }), { name: 'cover-tag', cover: null });
  [card] = (await run(user, 'hub_search', { query: 'cover-tag' })).packages;
  assert.equal(card.cover, undefined);
  assert.deepEqual(card.previews, {});
});

/** A w × h PNG filled with one colour. */
function solidPng(w: number, h: number, rgb: [number, number, number]): Uint8Array<ArrayBuffer> {
  const png = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) png.data.set([...rgb, 255], i * 4);
  return new Uint8Array(PNG.sync.write(png));
}

test('a card carries a blurred placeholder for each cover, worked out when it is published', async () => {
  const ctx = createContext(tmpProject());
  writeTile(ctx.project.dir, 'Blur');
  // the packed covers: a light one and a dark one, each gets its own placeholder
  const packed = await run(ctx, 'pack_component', { tag: 'price-tag', version: '1.0.0', name: 'blur-tag', preview: false });
  const entries = unzipSync(fs.readFileSync(packed.file));
  entries['preview/light.png'] = solidPng(320, 180, [240, 240, 240]);
  entries['preview/dark.png'] = solidPng(320, 180, [20, 20, 30]);
  await hubPublish(zipSync(entries));
  let [card] = (await run(user, 'hub_search', { query: 'blur-tag' })).packages;
  assert.equal(card.placeholders.light, placeholderOf(entries['preview/light.png']));
  assert.equal(card.placeholders.dark, placeholderOf(entries['preview/dark.png']));
  // it decodes to the cover's shape (16:9) and colour
  const light = thumbHashToRGBA(Buffer.from(card.placeholders.light, 'base64'));
  assert.ok(Math.abs(light.w / light.h - 16 / 9) < 0.2, `${light.w}x${light.h}`);
  assert.ok(light.rgba[0] > 200, String(light.rgba[0]));
  assert.ok(thumbHashToRGBA(Buffer.from(card.placeholders.dark, 'base64')).rgba[0] < 60);

  // a chosen cover brings its own placeholder for both themes; going back to the packed ones brings theirs back
  const banner = path.join(ctx.project.dir, 'banner.png');
  fs.writeFileSync(banner, solidPng(160, 90, [200, 30, 30]));
  await run(ctx, 'hub_cover', { name: 'blur-tag', image: 'banner.png' });
  [card] = (await run(user, 'hub_search', { query: 'blur-tag' })).packages;
  assert.equal(card.placeholders.light, placeholderOf(fs.readFileSync(banner)));
  assert.equal(card.placeholders.dark, card.placeholders.light);
  await run(ctx, 'hub_cover', { name: 'blur-tag', reset: true });
  card = await run(user, 'hub_info', { name: 'blur-tag' });
  assert.equal(card.placeholders.light, placeholderOf(entries['preview/light.png']));

  // what is not a placeholder is not kept
  const cover = await fetch(`${base}/v1/packages/blur-tag/cover`, {
    method: 'POST',
    body: new Uint8Array(solidPng(16, 9, [1, 2, 3])) as unknown as BodyInit,
    headers: { ...admin, 'x-moga-placeholder': '<script>' },
  });
  assert.equal(cover.status, 200);
  [card] = (await run(user, 'hub_search', { query: 'blur-tag' })).packages;
  assert.equal(card.placeholders, undefined);
});

test('the backfill gives packages published before placeholders theirs', async () => {
  const ctx = createContext(tmpProject());
  writeTile(ctx.project.dir, 'Old');
  const packed = await run(ctx, 'pack_component', { tag: 'price-tag', version: '1.0.0', name: 'old-tag', preview: false });
  const entries = unzipSync(fs.readFileSync(packed.file));
  entries['preview/light.png'] = solidPng(64, 36, [250, 250, 250]);
  // an older MOGA: no placeholders sent, with the package or the cover
  const sent = await fetch(`${base}/v1/packages`, { method: 'POST', body: zipSync(entries) as unknown as BodyInit, headers: admin });
  assert.equal(sent.status, 201);
  const blue = solidPng(32, 18, [0, 90, 200]);
  await fetch(`${base}/v1/packages/old-tag/cover`, { method: 'POST', body: new Uint8Array(blue) as unknown as BodyInit, headers: admin });
  assert.equal((await run(user, 'hub_info', { name: 'old-tag' })).placeholders, undefined);

  const versions = (await env.DB.prepare(MISSING.versions).all<VersionRow>()).results;
  const covers = (await env.DB.prepare(MISSING.covers).all<CoverRow>()).results;
  assert.ok(versions.some((v) => v.name === 'old-tag'));
  for (const sql of await backfill(base, versions, covers)) await env.DB.prepare(sql).run();
  assert.equal((await run(user, 'hub_info', { name: 'old-tag' })).placeholders.light, placeholderOf(blue));
  await run(ctx, 'hub_cover', { name: 'old-tag', reset: true });
  assert.equal((await run(user, 'hub_info', { name: 'old-tag' })).placeholders.light, placeholderOf(entries['preview/light.png']));
  // run again: nothing left to do for it
  assert.ok(!(await env.DB.prepare(MISSING.versions).all<VersionRow>()).results.some((v) => v.name === 'old-tag'));
});

const admin = { authorization: 'Bearer secret' };
/** Downloads recorded `back` days ago, as if they had happened then. */
const downloadedOn = (name: string, back: number, count: number) =>
  env.DB.prepare(`INSERT INTO downloads (name, day, count) VALUES (?, ?, ?) ON CONFLICT (name, day) DO UPDATE SET count = count + excluded.count`)
    .bind(name, dayOf(back), count)
    .run();

test('downloads count per day; hot, rising and new rank packages from them', async () => {
  const ctx = createContext(tmpProject());
  for (const name of ['rank-a', 'rank-b', 'rank-c']) {
    writeTile(ctx.project.dir, name);
    await run(ctx, 'hub_publish', { tag: 'price-tag', version: '1.0.0', name, preview: false });
  }
  await downloadedOn('rank-a', 10, 10); // popular the week before, quiet now
  await downloadedOn('rank-a', 1, 2);
  await downloadedOn('rank-b', 9, 1);
  await downloadedOn('rank-b', 0, 5); // taking off
  await run(createContext(tmpProject()), 'hub_import', { name: 'rank-c' });
  await Promise.all(pending);
  const today = await env.DB.prepare(`SELECT count FROM downloads WHERE name = 'rank-c' AND day = ?`).bind(dayOf()).first<{ count: number }>();
  assert.equal(today?.count, 1, 'a download counts toward its day');

  const order = async (sort: string) => (await run(user, 'hub_search', { query: 'rank-', sort })).packages.map((p: { name: string }) => p.name);
  assert.deepEqual(await order('hot'), ['rank-b', 'rank-a', 'rank-c']);
  assert.deepEqual(
    (await run(user, 'hub_search', { query: 'rank-', sort: 'hot' })).packages.map((p: { recent: number }) => p.recent),
    [5, 2, 1],
  );
  assert.deepEqual(await order('rising'), ['rank-b'], 'rising needs 3 downloads this week and more than the week before');
  assert.deepEqual(await order('new'), ['rank-c', 'rank-b', 'rank-a']);
  assert.equal((await fetch(`${base}/v1/packages?sort=loud`)).status, 400);
});

test('signed-in people keep favorites; a package taken off the Hub stays on the list, marked, until removed', async () => {
  delete process.env.MOGA_HUB_TOKEN;
  try {
    await assert.rejects(run(user, 'hub_favorite', { name: 'rank-a' }), /sign in first/);
    await signInAs('code-ana2');
    assert.equal((await run(user, 'hub_favorite', { name: 'rank-a' })).favorites, 1);
    assert.equal((await run(user, 'hub_favorite', { name: 'rank-a' })).favorites, 1, 'keeping it again counts once');
    await run(user, 'hub_favorite', { name: 'rank-b' });
    await assert.rejects(run(user, 'hub_favorite', { name: 'no-such-thing' }), /no package/);
    assert.equal((await run(user, 'hub_info', { name: 'rank-a' })).favorites, 1);
    assert.equal((await run(user, 'hub_search', { query: 'rank-', sort: 'favorites' })).packages[0].favorites, 1);

    let list = (await run(user, 'hub_favorites')).favorites;
    assert.deepEqual(
      list.map((f: { name: string; available: boolean }) => [f.name, f.available]),
      [
        ['rank-b', true],
        ['rank-a', true],
      ],
    );
    assert.equal(list[0].package.title, 'Price tag');

    // taken off: unlisted, and deleted (a new package may take the name later; it is not kept)
    await fetch(`${base}/v1/packages/rank-a/unlist`, { method: 'POST', headers: admin });
    await fetch(`${base}/v1/packages/rank-b`, { method: 'DELETE', headers: admin });
    list = (await run(user, 'hub_favorites')).favorites;
    assert.deepEqual(
      list.map((f: { name: string; title: string; available: boolean; unavailable: string }) => [f.name, f.title, f.available, f.unavailable]),
      [
        ['rank-b', 'Price tag', false, 'deleted'],
        ['rank-a', 'Price tag', false, 'unlisted'],
      ],
    );
    await assert.rejects(run(user, 'hub_favorite', { name: 'rank-a' }), /no longer on the hub/);

    // removed from the list, whatever became of it
    assert.equal((await run(user, 'hub_unfavorite', { name: 'rank-a' })).favorites, 0);
    await run(user, 'hub_unfavorite', { name: 'rank-b' });
    assert.deepEqual((await run(user, 'hub_favorites')).favorites, []);
    await run(user, 'hub_sign_out');
  } finally {
    process.env.MOGA_HUB_TOKEN = 'secret';
  }
});

test('a package has a live preview: the Hub builds each component as MOGA does and sets it alone in a document', async () => {
  const kit = createContext(tmpProject());
  const d = path.join(kit.project.dir, 'components', 'beat-dot');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'ease.ts'), 'export const ease = (t: number): number => t * t;\n');
  fs.writeFileSync(
    path.join(d, 'component.tsx'),
    "import { ease } from './ease.ts';\nexport default class extends HTMLElement {\n  renderAt(t: number, p: { size: number }) {\n    this.replaceChildren(<div style={`scale:${ease(t)}`}>{p.size}</div>);\n  }\n}\n",
  );
  fs.writeFileSync(
    path.join(d, 'schema.json'),
    JSON.stringify({
      title: 'Beat dot',
      description: 'A dot on the beat',
      'x-moga-label': 'green',
      'x-moga-icon': 'rocket',
      properties: { size: { type: 'number', default: 4, minimum: 1, maximum: 9, 'x-m3e-animatable': true } },
    }),
  );
  const r = await run(kit, 'hub_publish', { tag: 'beat-dot', version: '1.0.0', preview: false });
  const before = (await run(user, 'hub_search', { query: 'beat-dot' })).packages[0].imports;
  const res = await fetch(`${base}/v1/stage/${r.hash}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  const s = await res.json();
  assert.equal(s.name, 'beat-dot');
  const [item] = s.items;
  assert.equal(item.title, 'Beat dot');
  assert.deepEqual([item.label, item.icon], ['green', 'rocket'], 'its chip takes the label and icon its schema gives');
  const c = item.doc.components['beat-dot'];
  assert.match(c.code, /t \* t/, 'its own file is bundled in');
  assert.match(c.code, /__mogaH\("div"/, 'JSX makes DOM elements, as on the desktop');
  assert.doesNotMatch(c.code, /^import /m);
  assert.deepEqual(c.props.size, { type: 'number', default: 4 });
  assert.equal(item.doc.elements[0].props.tag, 'beat-dot');
  assert.deepEqual([item.doc.meta.width, item.doc.meta.height], [1920, 1080], 'a 16:9 frame');
  assert.deepEqual([item.doc.elements[0].props.w, item.doc.elements[0].props.h], [1920, 1080], 'unframed, it covers the frame');
  assert.deepEqual(item.doc.elements[0].anim, [], 'on its own clock: no prop is swept');
  assert.ok(s.tokens.md, 'the tokens a stage needs come with it');
  assert.ok(bucket.keys().includes(`stage/3/${r.hash}.json`), 'built once, then kept');
  assert.equal((await run(user, 'hub_search', { query: 'beat-dot' })).packages[0].imports, before, 'looking is not importing');
  assert.equal((await fetch(`${base}/v1/stage/sha256-${'0'.repeat(64)}`)).status, 404);
});

test('shared feedback goes to the hub under a random key: the frame anyone with the link may see, the report only MOGA', async () => {
  const { upload } = await import('../ops/registry/feedback-share.ts');
  const img = new PNG({ width: 4, height: 4 });
  const png = new Uint8Array(PNG.sync.write(img));
  const report = new TextEncoder().encode(JSON.stringify({ kind: 'moga-feedback-share', feedback: { id: 'x', note: 'too busy' } }));
  const u = (await upload({ 'screenshot.png': png, 'report.json': report }, { wait: async () => {} }))!;
  assert.match(u.key, /^[a-f0-9]{32}$/);
  assert.equal(u.tries, 2);
  assert.equal(u.screenshot, `${base}/v1/feedback/${u.key}/screenshot.png`);
  assert.deepEqual(new Uint8Array(await (await fetch(u.screenshot!)).arrayBuffer()), png);
  const at = `${base}/v1/feedback/${u.key}/report.json`;
  assert.equal((await fetch(at)).status, 404);
  assert.equal((await (await fetch(at, { headers: { authorization: 'Bearer secret' } })).json()).feedback.note, 'too busy');
  // a retry of the same upload is fine; something that is not what it says is refused, and not tried again
  assert.equal((await fetch(u.screenshot!, { method: 'PUT', body: png })).status, 200);
  assert.equal((await fetch(`${base}/v1/feedback/${'a'.repeat(32)}/screenshot.png`, { method: 'PUT', body: report })).status, 400);
  assert.equal(await upload({ 'screenshot.png': report }, { wait: async () => {} }), null);
  // a hub that cannot be reached is tried TRIES times, then the piece stays on this computer
  let waits = 0;
  assert.equal(await upload({ 'screenshot.png': png }, { hub: 'http://127.0.0.1:9', wait: async () => void waits++ }), null);
  assert.equal(waits, 3);
});

test("an official bundle's next version may be a source package under the same name; no other kind changes", async () => {
  const { packSource } = await import('../ops/source-packages.ts');
  const kit = createContext(tmpProject());
  writeTile(kit.project.dir, 'Kit');
  await run(kit, 'move_to_folder', { folder: 'kit', items: [{ kind: 'component', name: 'price-tag' }] });
  const send = (body: Uint8Array) =>
    fetch(`${base}/v1/packages`, { method: 'POST', body: body as unknown as BodyInit, headers: { ...admin, 'content-type': 'application/zip' } });
  const bundle = new Uint8Array(
    fs.readFileSync((await run(kit, 'pack_folder', { folder: 'kit', version: '1.0.0', name: '@moga/kit-port', preview: false })).file),
  );
  assert.equal((await send(bundle)).status, 201);
  const source = packSource(path.join(import.meta.dirname, '../engine/library/callouts'), {
    name: '@moga/kit-port',
    version: '2.0.0',
    title: 'Kit',
    description: 'The kit, in the engine format.',
  });
  assert.equal((await send(source.bytes)).status, 201);
  const found = (await (await fetch(`${base}/v1/packages?q=kit-port&kind=source`)).json()) as { packages: { name: string; kind: string }[] };
  assert.deepEqual(
    found.packages.map((p) => [p.name, p.kind]),
    [['@moga/kit-port', 'source']],
  );
  // with no kind (a MOGA from before 1.0), a source package is not listed
  const old = (await (await fetch(`${base}/v1/packages?q=kit-port`)).json()) as { packages: unknown[] };
  assert.equal(old.packages.length, 0);
  // the older version is still the bundle it was
  const first = await fetch(`${base}/v1/packages/${encodeURIComponent('@moga/kit-port')}`).then(
    (r) => r.json() as Promise<{ versions: { version: string }[] }>,
  );
  assert.deepEqual(first.versions.map((v) => v.version).sort(), ['1.0.0', '2.0.0']);
  // a source package cannot take over a component's name
  const tile = new Uint8Array(
    fs.readFileSync((await run(kit, 'pack_component', { tag: 'price-tag', version: '1.0.0', name: '@moga/tile-only', preview: false })).file),
  );
  assert.equal((await send(tile)).status, 201);
  const over = packSource(path.join(import.meta.dirname, '../engine/library/callouts'), {
    name: '@moga/tile-only',
    version: '2.0.0',
    title: 'T',
    description: 'T',
  });
  assert.equal((await send(over.bytes)).status, 409);
});
