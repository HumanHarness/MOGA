// Media packages (kind "media"): pictures, video and sound on MOGA Hub with what each is, found by type and use, heard
// before importing, and imported item by item. Against the Worker in this process; packages built by hand, no ffmpeg
// (packing measures with it: test/media-pack.test.ts).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Env } from '../hub/worker.ts';
import { d1, r2, serve } from '../hub/local.ts';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { publish as hubPublish } from '../ops/hub.ts';
import { setItemMedia } from '../ops/hub-covers.ts';
import { checkMediaInfo, checkMediaLicence, decodePeaks, encodePeaks, mediaTypeOf } from '../ops/media-meta.ts';
import { contentHash, readAny, sha, zipPackage, type MediaManifest, type ManifestItem } from '../ops/package-format.ts';
import { tmpProject } from './helpers.ts';

process.env.MOGA_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-home-'));
const bucket = r2();
const env: Env = { DB: d1(), BLOBS: bucket, HUB_ADMIN_TOKEN: 'secret' };
const { server, url: base } = await serve(env);
process.env.MOGA_HUB_URL = base;
process.env.MOGA_HUB_TOKEN = 'secret';
after(() => server.close());
const run = (ctx: ReturnType<typeof createContext>, name: string, input: Record<string, unknown> = {}): Promise<any> => registry.run(name, input, ctx);

const peaks = encodePeaks(Array.from({ length: 256 }, (_, k) => [-Math.sin(k / 40), Math.sin(k / 40)] as [number, number]));
/** A media package of these files, each with its info, as pack_media would make it. */
function mediaPackage(o: { name: string; version?: string; license?: string; items: (ManifestItem & { bytes: Uint8Array })[] }): Uint8Array {
  const files = Object.fromEntries(o.items.map((i) => [`media/${i.name}`, i.bytes]));
  const hashes = Object.fromEntries(Object.entries(files).map(([k, b]) => [k, sha(b)]));
  const m: MediaManifest = {
    format: 1,
    kind: 'media',
    name: o.name,
    version: o.version ?? '1.0.0',
    title: o.name,
    description: '',
    license: o.license ?? 'CC0-1.0',
    folder: o.name,
    items: o.items.map(({ bytes: _b, ...i }) => i),
    files: hashes,
    hash: contentHash(hashes),
  };
  return zipPackage(m, files);
}
const whoosh = (): ManifestItem & { bytes: Uint8Array } => ({
  kind: 'media',
  name: 'sfx/whoosh/whoosh-fast-01.ogg',
  title: 'Fast whoosh',
  description: 'Short airy whoosh, 0.6 s, for a slide-in',
  media: { type: 'audio', use: 'sfx', duration: 0.6, peaks },
  bytes: crypto.randomBytes(3000),
});
const bed = (): ManifestItem & { bytes: Uint8Array } => ({
  kind: 'media',
  name: 'music/bed-calm.mp3',
  title: 'Calm bed',
  media: { type: 'audio', use: 'music', duration: 32, loop: { start: 0, end: 32 }, bpm: 90, credit: { author: 'Ana', source: 'https://example.com/bed' } },
  bytes: crypto.randomBytes(5000),
});
const paper = (): ManifestItem & { bytes: Uint8Array } => ({
  kind: 'media',
  name: 'textures/paper.png',
  media: { type: 'image', use: 'texture', width: 2048, height: 2048 },
  bytes: crypto.randomBytes(2000),
});

test("a media item's info is checked: its type is the file's, each field in range, peaks round-trip", () => {
  assert.equal(mediaTypeOf('a/b.OGG'), 'audio');
  assert.equal(mediaTypeOf('x.webm'), 'video');
  assert.equal(mediaTypeOf('x.svg'), 'image');
  assert.deepEqual(checkMediaInfo('x.ogg', { type: 'audio', use: 'sfx', duration: 0.61234 }), { type: 'audio', use: 'sfx', duration: 0.612 });
  assert.throws(() => checkMediaInfo('x.ogg', { type: 'video' }), /type is "video", but the file is audio/);
  assert.throws(() => checkMediaInfo('x.ogg', { type: 'audio', use: 'footage' }), /use is one of music, sfx/);
  assert.throws(() => checkMediaInfo('x.png', { type: 'image', duration: 3 }), /duration/);
  assert.throws(() => checkMediaInfo('x.mp3', { type: 'audio', duration: 10, loop: { start: 4, end: 2 } }), /loop/);
  assert.throws(() => checkMediaInfo('x.mp3', { type: 'audio', credit: { source: 'ftp://x' } }), /credit.source/);
  assert.throws(() => checkMediaInfo('x.mp3', { type: 'audio', peaks: 'not base64!' }), /peaks/);
  const back = decodePeaks(peaks);
  assert.equal(back.length, 256);
  assert.ok(Math.abs(back[100][1] - Math.sin(100 / 40)) < 0.01);
  // a BY licence names who made each file
  checkMediaLicence('CC0-1.0', [{ name: 'a.ogg' }]);
  assert.throws(() => checkMediaLicence('MIT', [{ name: 'a.ogg' }]), /CC0-1.0, CC-BY-4.0, CC-BY-SA-4.0 only/);
  assert.throws(() => checkMediaLicence('CC-BY-4.0', [{ name: 'a.ogg', media: { type: 'audio' } }]), /asks for credit.*a\.ogg/);
  checkMediaLicence('CC-BY-4.0', [{ name: 'a.ogg', media: { type: 'audio', credit: { author: 'A', source: 'https://a.example' } } }]);
});

test('a media package holds media only, under a media licence; it reads back with its items and their info', () => {
  const bytes = mediaPackage({ name: 'ui-sounds', items: [whoosh(), bed()] });
  const { manifest } = readAny(bytes);
  assert.equal(manifest.kind, 'media');
  assert.deepEqual(
    (manifest as MediaManifest).items.map((i) => [i.name, i.media?.use]),
    [
      ['sfx/whoosh/whoosh-fast-01.ogg', 'sfx'],
      ['music/bed-calm.mp3', 'music'],
    ],
  );
  assert.throws(() => readAny(mediaPackage({ name: 'x', license: 'MIT', items: [whoosh()] })), /media are published under/);
  assert.throws(() => readAny(mediaPackage({ name: 'x', license: 'CC-BY-4.0', items: [whoosh()] })), /asks for credit/);
  assert.ok(readAny(mediaPackage({ name: 'x', license: 'CC-BY-4.0', items: [bed()] })));
  const wrong = { ...whoosh(), media: { type: 'image' as const } };
  assert.throws(() => readAny(mediaPackage({ name: 'x', items: [wrong] })), /but the file is audio/);
});

test('the Hub lists media packages only when asked; their items are found by type and use, and heard before importing', async () => {
  const ctx = createContext(tmpProject());
  const [whooshNow, bedNow] = [whoosh(), bed()];
  const sounds = await hubPublish(mediaPackage({ name: 'ui-sounds', items: [whooshNow, bedNow] }));
  await hubPublish(mediaPackage({ name: 'paper-textures', items: [paper()] }));

  // search with no kind is what a MOGA from before media packages reads: none of them
  const plain = (await run(ctx, 'hub_search', {})).packages;
  assert.ok(!plain.some((c: any) => c.kind === 'media'));
  const media = (await run(ctx, 'hub_search', { kind: 'media' })).packages;
  assert.deepEqual(media.map((c: any) => c.name).sort(), ['paper-textures', 'ui-sounds']);
  assert.deepEqual(media.find((c: any) => c.name === 'ui-sounds').contents, { audio: 2 });
  // the raw item list with no kind leaves them out too, unless asked (media=1, which this MOGA sends)
  const raw = (await (await fetch(`${base}/v1/items?q=ui-sounds`)).json()) as { items: unknown[] };
  assert.equal(raw.items.length, 0);
  assert.equal(((await (await fetch(`${base}/v1/items?q=ui-sounds&media=1`)).json()) as { items: unknown[] }).items.length, 2);

  // by type and by use: 音效 is sound for effects, 音乐 sound for music, 图片 pictures
  const sfx = (await run(ctx, 'hub_items', { kind: 'media', type: 'audio', use: 'sfx' })).items;
  assert.deepEqual(
    sfx.map((i: any) => i.name),
    ['sfx/whoosh/whoosh-fast-01.ogg'],
  );
  assert.equal(sfx[0].title, 'Fast whoosh');
  assert.equal(sfx[0].description, 'Short airy whoosh, 0.6 s, for a slide-in');
  assert.deepEqual(sfx[0].media, { type: 'audio', use: 'sfx', duration: 0.6, peaks });
  // its file's own hash, so the same file in two packages is shown once
  assert.equal(sfx[0].sha256, crypto.createHash('sha256').update(whooshNow.bytes).digest('hex'));
  assert.equal(sfx[0].import, 'ui-sounds --items media:sfx/whoosh/whoosh-fast-01.ogg');
  const music = (await run(ctx, 'hub_items', { kind: 'media', use: 'music' })).items;
  assert.deepEqual(music[0].media.credit, { author: 'Ana', source: 'https://example.com/bed' });
  assert.deepEqual(
    (await run(ctx, 'hub_items', { kind: 'media', type: 'image' })).items.map((i: any) => i.name),
    ['textures/paper.png'],
  );
  // words find a sound by its description
  assert.deepEqual(
    (await run(ctx, 'hub_items', { query: 'slide-in' })).items.map((i: any) => i.name),
    ['sfx/whoosh/whoosh-fast-01.ogg'],
  );
  assert.equal((await fetch(`${base}/v1/items?kind=media&type=smell`)).status, 400);

  // a sound to hear: only an .m4a, only for a sound, only by its publisher; served whole or from where it is asked
  const m4a = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode('ftypM4A '), ...crypto.randomBytes(2000)]);
  await setItemMedia(sounds.hash, 'sfx/whoosh/whoosh-fast-01.ogg', 'audio', m4a);
  const heard = (await run(ctx, 'hub_items', { kind: 'media', use: 'sfx' })).items[0];
  assert.equal(heard.audio, `${base}/v1/items/${sounds.hash}/media/${encodeURIComponent('sfx/whoosh/whoosh-fast-01.ogg')}/preview.m4a`);
  const whole = await fetch(heard.audio);
  assert.equal(whole.headers.get('content-type'), 'audio/mp4');
  assert.deepEqual(new Uint8Array(await whole.arrayBuffer()), m4a);
  const part = await fetch(heard.audio, { headers: { range: 'bytes=8-15' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 8-15/${m4a.length}`);
  assert.deepEqual(new Uint8Array(await part.arrayBuffer()), m4a.subarray(8, 16));
  await assert.rejects(setItemMedia(sounds.hash, 'sfx/whoosh/whoosh-fast-01.ogg', 'audio', crypto.randomBytes(100)), /m4a/);
  await assert.rejects(setItemMedia(sounds.hash, 'sfx/whoosh/whoosh-fast-01.ogg', 'sprite', new Uint8Array([0xff, 0xd8, 0xff, 1])), /JPEG/);
  await assert.rejects(setItemMedia(sounds.hash, 'sfx/whoosh/whoosh-fast-01.ogg', 'audio', new Uint8Array(600 * 1024)), /at most/);

  // new words for the same files are a new version (nothing stored twice): the item says them, and keeps its sound
  await hubPublish(mediaPackage({ name: 'ui-sounds', version: '1.0.1', items: [{ ...whooshNow, description: 'A softer word for it' }, bedNow] }));
  const reworded = (await run(ctx, 'hub_items', { kind: 'media', use: 'sfx' })).items[0];
  assert.equal(reworded.description, 'A softer word for it');
  assert.equal(reworded.audio, heard.audio);

  // seen or heard before importing (?preview=1, the Studio's Marketplace) is no download; a byte range is answered
  const downloads = async () => (await run(ctx, 'hub_info', { name: 'ui-sounds' })).imports;
  const before = await downloads();
  const seen = await fetch(`${reworded.file}?preview=1`);
  assert.equal(seen.headers.get('accept-ranges'), 'bytes');
  assert.deepEqual(new Uint8Array(await seen.arrayBuffer()), new Uint8Array(whooshNow.bytes));
  const piece = await fetch(`${reworded.file}?preview=1`, { headers: { range: 'bytes=2-9' } });
  assert.equal(piece.status, 206);
  assert.equal(piece.headers.get('content-range'), `bytes 2-9/${whooshNow.bytes.length}`);
  assert.deepEqual(new Uint8Array(await piece.arrayBuffer()), new Uint8Array(whooshNow.bytes).slice(2, 10));
  // a video player's first request, the whole file as a range, is a 206 too: Chromium seeks only after one
  const all = await fetch(`${reworded.file}?preview=1`, { headers: { range: 'bytes=0-' } });
  assert.equal(all.status, 206);
  assert.equal(all.headers.get('content-range'), `bytes 0-${whooshNow.bytes.length - 1}/${whooshNow.bytes.length}`);
  assert.deepEqual(new Uint8Array(await all.arrayBuffer()), new Uint8Array(whooshNow.bytes));
  const tail = await fetch(reworded.file, { headers: { range: 'bytes=-4' } });
  assert.deepEqual(new Uint8Array(await tail.arrayBuffer()), new Uint8Array(whooshNow.bytes).slice(-4));
  assert.equal((await fetch(reworded.file, { headers: { range: 'bytes=999999-' } })).status, 416);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(await downloads(), before, 'a preview and a later part are no download');

  // outside MOGA: the file itself, whole from its pieces (a download), and an agent's MCP search with the same filters
  const file = await fetch(reworded.file);
  assert.equal(file.headers.get('content-type'), 'audio/ogg');
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), new Uint8Array(whooshNow.bytes));
  assert.equal((await fetch(reworded.file.replace('whoosh-fast-01', 'whoosh-slow-01'))).status, 404);
  const mcp = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_media', arguments: { query: 'softer', use: 'sfx' } } }),
  });
  const found = JSON.parse(((await mcp.json()) as any).result.content[0].text);
  assert.deepEqual(
    found.map((f: any) => [f.name, f.use, f.duration, f.license, f.file, f.preview, f.import]),
    [
      [
        'sfx/whoosh/whoosh-fast-01.ogg',
        'sfx',
        0.6,
        'CC0-1.0',
        reworded.file,
        reworded.audio,
        'moga hub_import ui-sounds --items media:sfx/whoosh/whoosh-fast-01.ogg',
      ],
    ],
  );
  assert.ok(!('peaks' in found[0]));

  // one sound alone into a project, filed in the package's folder
  const got = await run(ctx, 'hub_import', { name: 'ui-sounds', items: ['media:sfx/whoosh/whoosh-fast-01.ogg'] });
  assert.deepEqual(got.added, ['media:sfx/whoosh/whoosh-fast-01.ogg']);
  assert.ok(fs.existsSync(path.join(ctx.project.dir, 'media', 'sfx', 'whoosh', 'whoosh-fast-01.ogg')));
  assert.ok(!fs.existsSync(path.join(ctx.project.dir, 'media', 'music', 'bed-calm.mp3')));
  assert.deepEqual(
    (await run(ctx, 'hub_items', { kind: 'media', use: 'sfx' })).items.map((i: any) => !!i.imported),
    [true],
  );

  // it keeps what it is, where it came from and its words, so it is still credited and found by them
  const table = JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'library', 'media.json'), 'utf8'));
  const [id, entry] = Object.entries(table).find(([, e]: any) => e.path === 'media/sfx/whoosh/whoosh-fast-01.ogg') as [string, any];
  assert.deepEqual(entry.info, { use: 'sfx' });
  assert.deepEqual(entry.from, { package: 'ui-sounds', version: '1.0.1', license: 'CC0-1.0' });
  const said = JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'descriptions.json'), 'utf8'))[`media:${id}`];
  assert.equal(said.text, 'A softer word for it');
  const hits = (await run(ctx, 'search', { query: 'softer word', kind: 'media' })) as any;
  assert.ok(JSON.stringify(hits).includes('whoosh-fast-01'), JSON.stringify(hits).slice(0, 300));

  // the bed comes with its credit; the credits list says it, ready to paste
  await run(ctx, 'hub_import', { name: 'ui-sounds', items: ['media:music/bed-calm.mp3'] });
  assert.deepEqual(
    (await run(ctx, 'media_credits')).credits.map((c: any) => c.line),
    ['bed-calm by Ana (https://example.com/bed), CC0-1.0'],
  );
  // a description the project wrote itself is its own, not replaced by a later import
  await run(ctx, 'describe', { ref: `media:${id}`, text: 'Our whoosh' });
  await run(ctx, 'hub_import', { name: 'ui-sounds', items: ['media:sfx/whoosh/whoosh-fast-01.ogg'] });
  assert.equal(JSON.parse(fs.readFileSync(path.join(ctx.project.dir, 'descriptions.json'), 'utf8'))[`media:${id}`].text, 'Our whoosh');
});

test("a bundle's media that say nothing of themselves are typed by their name, found by type, and can be measured later", async () => {
  // a bundle packed before media said what they are: its clip and its sound carry no media info at all
  const clip = crypto.randomBytes(4000);
  const tick = crypto.randomBytes(1000);
  const files = { 'media/footage/leaf-shadows.mp4': clip, 'media/ticks/tick.wav': tick };
  const hashes = Object.fromEntries(Object.entries(files).map(([k, b]) => [k, sha(b)]));
  const m = {
    format: 1 as const,
    kind: 'bundle' as const,
    name: 'old-footage',
    version: '1.0.0',
    title: 'Old footage',
    description: '',
    license: 'MIT',
    folder: 'footage',
    items: [
      { kind: 'media' as const, name: 'footage/leaf-shadows.mp4' },
      { kind: 'media' as const, name: 'ticks/tick.wav' },
    ],
    files: hashes,
    hash: contentHash(hashes),
  };
  const r = await hubPublish(zipPackage(m, files));
  // as the Hub kept them before items said what media they are (the live @moga/footage): no media info at all
  const row = await env.DB.prepare(`SELECT items FROM versions WHERE hash = ?`).bind(r.hash).first<{ items: string }>();
  const bare = (JSON.parse(row!.items) as Record<string, unknown>[]).map(({ media: _m, ...i }) => i);
  await env.DB.prepare(`UPDATE versions SET items = ? WHERE hash = ?`).bind(JSON.stringify(bare), r.hash).run();
  const ctx = createContext(tmpProject());
  const videos = (await run(ctx, 'hub_items', { kind: 'media', type: 'video', query: 'old-footage' })).items;
  assert.deepEqual(
    videos.map((i: any) => [i.name, i.media]),
    [['footage/leaf-shadows.mp4', { type: 'video' }]],
  );
  // a sound without a use is no picture, video or music: not under 视频, nor under 音乐
  assert.deepEqual((await run(ctx, 'hub_items', { kind: 'media', use: 'music', query: 'old-footage' })).items, []);
  const info = await fetch(`${base}/v1/packages/old-footage`).then((x) => x.json() as Promise<{ items: { name: string; media?: unknown }[] }>);
  assert.deepEqual(
    info.items.map((i) => i.media),
    [{ type: 'video' }, { type: 'audio' }],
  );

  // measured later (scripts/hub-media-backfill.ts): duration and size join what it is; a wrong type is refused
  const { setItemInfo, setItemMedia: send } = await import('../ops/hub-covers.ts');
  await setItemInfo(r.hash, 'footage/leaf-shadows.mp4', { type: 'video', duration: 6.5, width: 1920, height: 1080, fps: 30 });
  await assert.rejects(setItemInfo(r.hash, 'footage/leaf-shadows.mp4', { type: 'audio', duration: 2 }), /but the file is video/);
  // its frames are taken now that it is known as a video
  await send(r.hash, 'footage/leaf-shadows.mp4', 'sprite', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...crypto.randomBytes(100)]));
  const after = (await run(ctx, 'hub_items', { kind: 'media', type: 'video', query: 'old-footage' })).items[0];
  assert.deepEqual(after.media, { type: 'video', duration: 6.5, width: 1920, height: 1080, fps: 30 });
  assert.ok(after.sprite);
  // imported, a video is filed where the library lists it (a reference: videos are listed so), in the bundle's folder,
  // and packing that folder again takes it along
  const into = createContext(tmpProject());
  await run(into, 'hub_import', { name: 'old-footage' });
  const filed = JSON.parse(fs.readFileSync(path.join(into.project.dir, 'library', 'folders.json'), 'utf8')).items;
  assert.equal(filed['reference:media/footage/leaf-shadows.mp4'], 'footage');
  assert.equal(filed['media:media/ticks/tick.wav'], 'footage');
  const again = await run(into, 'folder_bundle', { folder: 'footage' });
  assert.deepEqual(again.items.map((i: any) => `${i.kind}:${i.name}`).sort(), ['media:footage/leaf-shadows.mp4', 'media:ticks/tick.wav']);
  // hub_info says which of a bundle's items a project has, and what brings in just one
  const one = createContext(tmpProject());
  await run(one, 'hub_import', { name: 'old-footage', items: ['media:ticks/tick.wav'] });
  const held = (await run(one, 'hub_info', { name: 'old-footage' })).items.map((i: any) => [i.name, !!i.imported, i.import]);
  assert.deepEqual(held, [
    ['footage/leaf-shadows.mp4', false, 'old-footage --items media:footage/leaf-shadows.mp4'],
    ['ticks/tick.wav', true, 'old-footage --items media:ticks/tick.wav'],
  ]);
  const { missing } = await import('../scripts/hub-media-backfill.ts');
  assert.deepEqual(missing(after), ['cover']);
  assert.deepEqual(missing({ kind: 'media', name: 'ticks/tick.wav', media: { type: 'audio' }, package: { name: 'x', hash: r.hash } }), [
    'duration',
    'peaks',
    'sound',
  ]);
});
