// Cover thumbnails on MOGA Hub (ops/thumb.ts, hub/covers.ts, docs/decisions/hub.md#thumbnails): each cover, packed,
// chosen or an item's, also goes to the Hub as a 640-pixel WebP the listing gives as thumbs, cached for good under a URL
// that names its content; scripts/hub-thumbs-backfill.ts makes the ones published before. The Worker runs in this
// process on in-memory SQLite.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import { PNG } from 'pngjs';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { publishWithThumbs, setItemCover } from '../ops/hub-covers.ts';
import { thumbOf } from '../ops/thumb.ts';
import {
  apply as thumbsBackfill,
  cardJobs,
  itemJobs,
  MISSING as THUMBS_MISSING,
  rowJobs,
  unique,
  type VersionRow as ThumbVersionRow,
} from '../scripts/hub-thumbs-backfill.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const bucket = r2();
const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'secret' };
const { server, url: base } = await serve(env);
process.env.MOGA_HUB_URL = base;
process.env.MOGA_HUB_TOKEN = 'secret';
after(() => server.close());

const admin = { authorization: 'Bearer secret' };
const user = createContext(tmpProject());
const run = (ctx: typeof user, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);

function writeTile(dir: string, label: string) {
  const d = path.join(dir, 'components', 'price-tag');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(
    path.join(d, 'component.js'),
    `export default class extends HTMLElement {\n  renderAt(t, p) {\n    this.textContent = '${label} ' + p.value;\n  }\n}\n`,
  );
  fs.writeFileSync(
    path.join(d, 'schema.json'),
    JSON.stringify({ title: 'Price tag', description: 'A price', properties: { value: { type: 'number', default: 9 } } }),
  );
}

/** A w × h PNG filled with one colour. */
function solidPng(w: number, h: number, rgb: [number, number, number]): Uint8Array<ArrayBuffer> {
  const png = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) png.data.set([...rgb, 255], i * 4);
  return new Uint8Array(PNG.sync.write(png));
}

test('a thumbnail is the picture 640 pixels wide, never wider than it was', async () => {
  assert.deepEqual(webpSize(await thumbOf(new Uint8Array(solidPng(1920, 1080, [10, 20, 30])))), [640, 360]);
  assert.deepEqual(webpSize(await thumbOf(new Uint8Array(solidPng(320, 180, [10, 20, 30])))), [320, 180]);
  await assert.rejects(thumbOf(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])));
});

/** A WebP's width and height, from its VP8 frame header (a lossy WebP, as ops/thumb.ts makes). */
function webpSize(b: Uint8Array): [number, number] {
  assert.equal(Buffer.from(b.subarray(8, 16)).toString('latin1'), 'WEBPVP8 ');
  return [(b[26]! | (b[27]! << 8)) & 0x3fff, (b[28]! | (b[29]! << 8)) & 0x3fff];
}

test('each cover gets a 640-pixel WebP thumbnail beside it, which the card lists as thumbs; the backfill makes the missing ones', async () => {
  const ctx = createContext(tmpProject());
  writeTile(ctx.project.dir, 'Thumb');
  const packed = await run(ctx, 'pack_component', { tag: 'price-tag', version: '1.0.0', name: 'thumb-tag', preview: false });
  const entries = unzipSync(fs.readFileSync(packed.file));
  entries['preview/light.png'] = solidPng(1280, 720, [240, 240, 240]);
  entries['preview/dark.png'] = solidPng(1280, 720, [20, 20, 30]);
  const r = await publishWithThumbs(zipSync(entries));
  let [card] = (await run(user, 'hub_search', { query: 'thumb-tag' })).packages;
  assert.match(card.thumbs.light, new RegExp(`^${base}/v1/previews/${r.hash}/light\\.640\\.webp\\?v=[0-9a-f]{12}$`));
  assert.match(card.thumbs.dark, /\/dark\.640\.webp\?v=/);
  assert.equal(card.previews.light, `${base}/v1/previews/${r.hash}/light.png`, 'previews stay as they were');
  const got = await fetch(card.thumbs.light);
  assert.equal(got.headers.get('content-type'), 'image/webp');
  assert.match(got.headers.get('cache-control') ?? '', /max-age=31536000, immutable/);
  const thumb = new Uint8Array(await got.arrayBuffer());
  assert.deepEqual(webpSize(thumb), [640, 360]);
  assert.ok(thumb.length < 10_000, `${thumb.length} bytes`);

  // new covers for the same content: thumbnails of them, under a new ?v=
  entries['preview/light.png'] = solidPng(1280, 720, [200, 30, 30]);
  await publishWithThumbs(zipSync(entries));
  const was = card.thumbs.light;
  [card] = (await run(user, 'hub_search', { query: 'thumb-tag' })).packages;
  assert.notEqual(card.thumbs.light, was);

  // only a WebP, of a cover the version has, from its publisher
  const put = (p: string, body: Uint8Array, headers: Record<string, string> = admin) =>
    fetch(`${base}${p}`, { method: 'PUT', body: body as unknown as BodyInit, headers });
  assert.equal((await put(`/v1/previews/${r.hash}/light.640.webp`, new Uint8Array(solidPng(4, 4, [1, 2, 3])))).status, 400);
  assert.equal((await put(`/v1/previews/${r.hash}/light.640.webp`, thumb, {})).status, 401);
  assert.equal((await put(`/v1/previews/${r.hash}/sepia.640.webp`, thumb)).status, 400);

  // a chosen cover brings its own, for both themes; going back brings the packed ones' back
  fs.writeFileSync(path.join(ctx.project.dir, 'banner.png'), solidPng(1920, 1080, [30, 120, 30]));
  const chosen = await run(ctx, 'hub_cover', { name: 'thumb-tag', image: 'banner.png' });
  [card] = (await run(user, 'hub_search', { query: 'thumb-tag' })).packages;
  assert.equal(card.thumbs.light, chosen.cover.replace(/\.png$/, '.640.webp'));
  assert.equal(card.thumbs.dark, card.thumbs.light);
  assert.deepEqual(webpSize(new Uint8Array(await (await fetch(card.thumbs.light)).arrayBuffer())), [640, 360]);
  await run(ctx, 'hub_cover', { name: 'thumb-tag', reset: true });
  assert.ok(!bucket.keys().includes(chosen.cover.split('/v1/')[1].replace(/\.png$/, '.640.webp')), "the chosen cover's thumbnail went with it");
  [card] = (await run(user, 'hub_search', { query: 'thumb-tag' })).packages;
  assert.match(card.thumbs.light, /\/light\.640\.webp\?v=/);

  // published by a MOGA from before thumbnails: no thumbs, until the backfill makes them
  writeTile(ctx.project.dir, 'Thumb old');
  const old = await run(ctx, 'pack_component', { tag: 'price-tag', version: '1.0.0', name: 'thumb-old', preview: false });
  const oldEntries = unzipSync(fs.readFileSync(old.file));
  oldEntries['preview/light.png'] = solidPng(960, 540, [250, 250, 250]);
  assert.equal((await fetch(`${base}/v1/packages`, { method: 'POST', body: zipSync(oldEntries) as unknown as BodyInit, headers: admin })).status, 201);
  [card] = (await run(user, 'hub_search', { query: 'thumb-old' })).packages;
  assert.equal(card.thumbs, undefined);
  const jobs = cardJobs(card);
  assert.deepEqual(
    jobs.map((j) => [j.what, j.to]),
    [['thumb-old light', `/v1/previews/${card.hash}/light.640.webp`]],
  );
  const d1Jobs = unique(rowJobs(base, (await env.DB.prepare(THUMBS_MISSING.versions).all<ThumbVersionRow>()).results, []));
  assert.ok(
    d1Jobs.some((j) => j.to === jobs[0]!.to),
    'D1 finds it too',
  );
  assert.equal(await thumbsBackfill(jobs, () => {}), 1);
  [card] = (await run(user, 'hub_search', { query: 'thumb-old' })).packages;
  assert.match(card.thumbs.light, /\/light\.640\.webp\?v=/);
  assert.deepEqual(cardJobs(card), [], 'run again: nothing left to do for it');

  // deleting a package deletes its thumbnails
  await run(ctx, 'hub_delete', { name: 'thumb-tag' });
  assert.ok(!bucket.keys().some((k) => k.startsWith(`previews/${r.hash}/`)));
});

test("an item's cover gets its thumbnail too, and a new cover drops the old one until its own comes", async () => {
  const ctx = createContext(tmpProject());
  writeTile(ctx.project.dir, 'Item');
  const r = await run(ctx, 'hub_publish', { tag: 'price-tag', version: '1.0.0', name: 'thumb-item', preview: false });
  await setItemCover(r.hash, 'component', 'price-tag', 'light', new Uint8Array(solidPng(960, 540, [240, 240, 240])));
  const item = async () => (await run(user, 'hub_items', { query: 'thumb-item' })).items[0];
  let it = await item();
  assert.match(it.thumbs.light, new RegExp(`/v1/items/${r.hash}/component/price-tag/light\\.640\\.webp\\?v=[0-9a-f]{12}$`));
  assert.equal(it.thumbs.dark, undefined);
  const got = await fetch(it.thumbs.light);
  assert.equal(got.headers.get('content-type'), 'image/webp');
  assert.match(got.headers.get('cache-control') ?? '', /immutable/);
  assert.deepEqual(itemJobs(it), []);
  const at = `${base}/v1/items/${r.hash}/component/price-tag`;
  const post = (file: string, body: Uint8Array) => fetch(`${at}/${file}`, { method: 'POST', body: body as unknown as BodyInit, headers: admin });
  assert.equal((await post('dark.640.webp', new Uint8Array(await got.arrayBuffer()))).status, 409, 'no dark cover to be a thumbnail of');
  // a cover sent by an older MOGA (the PNG alone): its old thumbnail is no longer listed
  assert.equal((await post('light.png', new Uint8Array(solidPng(960, 540, [200, 30, 30])))).status, 200);
  it = await item();
  assert.equal(it.thumbs, undefined);
  assert.deepEqual(
    itemJobs(it).map((j) => j.to),
    [`/v1/items/${r.hash}/component/price-tag/light.640.webp`],
  );
  assert.equal(await thumbsBackfill(itemJobs(it), () => {}), 1);
  assert.match((await item()).thumbs.light, /light\.640\.webp\?v=/);
});
