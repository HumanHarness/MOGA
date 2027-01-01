// `<Html>` pages' frames kept on the web as the desktop keeps them (ops/page-frames.ts, runtime/engine-page-frames.ts,
// ops/engine-baked.ts kind `pages`): a page's folder hashes as the engine's `folder_hash` does, so the names match.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { xxhash128 } from 'hash-wasm';
import { folderHashOf, pageFolderHash, pageKept } from '../ops/page-frames.ts';
import { bakedFramePath, putBakedFrame } from '../ops/engine-baked.ts';
import { pageFrames } from '../runtime/engine-page-frames.ts';
import type { Answered, Ask } from '../runtime/engine-media.ts';
import type { PageWanted } from '../runtime/engine-pages.ts';

test("a page's folder hashes as the engine hashes it (engine/src/outside/mod.rs, the same files and value)", async () => {
  const files: [string, string][] = [
    ['index.html', await xxhash128('<p>hi</p>')],
    ['a-b/c.css', await xxhash128('p{}')],
    ['a/c.js', await xxhash128('1')],
  ];
  assert.equal(await folderHashOf(files), 'e48ab68c7c68695a66b328825ba4ca89');
  assert.equal(await folderHashOf([...files].reverse()), 'e48ab68c7c68695a66b328825ba4ca89');
});

test("a page's folder is its files only: hidden ones, node_modules and the project's out/ are left out", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-page-folder-'));
  const site = path.join(dir, 'sites', 'card');
  fs.mkdirSync(path.join(site, 'css'), { recursive: true });
  fs.writeFileSync(path.join(site, 'index.html'), '<p>hi</p>');
  fs.writeFileSync(path.join(site, 'css', 'a.css'), 'p{}');
  const h = await pageFolderHash(dir, 'sites/card/index.html');
  assert.match(h!, /^[0-9a-f]{32}$/);
  assert.equal(
    h,
    await folderHashOf([
      ['index.html', await xxhash128('<p>hi</p>')],
      ['css/a.css', await xxhash128('p{}')],
    ]),
  );
  fs.writeFileSync(path.join(site, '.DS_Store'), 'x');
  fs.mkdirSync(path.join(site, 'node_modules'));
  fs.writeFileSync(path.join(site, 'node_modules', 'x.js'), 'x');
  assert.equal(await pageFolderHash(dir, 'sites/card/index.html'), h);
  // touched, the same bytes: the same; edited: another
  fs.utimesSync(path.join(site, 'index.html'), new Date(), new Date(Date.now() + 5000));
  assert.equal(await pageFolderHash(dir, 'sites/card/index.html'), h);
  fs.writeFileSync(path.join(site, 'css', 'a.css'), 'p{color:red}');
  assert.notEqual(await pageFolderHash(dir, 'sites/card/index.html'), h);
  // not kept: a page on the web, or one outside the project
  assert.equal(await pageFolderHash(dir, 'https://example.com/'), null);
  assert.equal(await pageFolderHash(dir, '../elsewhere.html'), null);
  // its frames are kept beside the preview's own, under names only
  const name = `${'ab'.repeat(16)}.rgba.z`;
  await putBakedFrame(dir, name, new Uint8Array([1, 2, 3]), false, 'pages');
  assert.equal(fs.readFileSync(path.join(dir, 'out', 'baked', 'pages', name)).length, 3);
  assert.equal(bakedFramePath(dir, '../x.rgba.z', 'pages'), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a folder with a video in it hashes the same in pieces, past 2 GiB too, and lets the server answer meanwhile', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-page-folder-'));
  const media = path.join(dir, 'media');
  fs.mkdirSync(media);
  fs.writeFileSync(path.join(media, 'card.html'), '<p>hi</p>');
  const clip = path.join(media, 'clip.mp4');
  const bytes = Buffer.alloc(40 * 2 ** 20 + 7, 5);
  for (let i = 0; i < bytes.length; i += 4093) bytes[i] = i % 251;
  fs.writeFileSync(clip, bytes);
  const page = ['card.html', await xxhash128('<p>hi</p>')] as [string, string];
  assert.equal(await pageFolderHash(dir, 'media/card.html'), await folderHashOf([page, ['clip.mp4', await xxhash128(bytes)]]));
  // three GiB of nothing: no disk is taken
  fs.truncateSync(clip, 3 * 2 ** 30);
  let turns = 0;
  const timer = setInterval(() => turns++, 1);
  const first = pageFolderHash(dir, 'media/card.html');
  await new Promise((r) => setTimeout(r, 20));
  // the page edited while its video is still being read: who asks now is told of the page as it is
  const second = pageFolderHash(dir, 'media/card.html');
  fs.writeFileSync(path.join(media, 'card.html'), '<p>edited</p>');
  const third = pageFolderHash(dir, 'media/card.html');
  const [a, b, c] = await Promise.all([first, second, third]);
  clearInterval(timer);
  assert.notEqual(a, c);
  assert.match(a!, /^[0-9a-f]{32}$/);
  assert.equal(a, b);
  assert.ok(turns > 50, `${turns} turns while it hashed`);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('which pages are kept is one rule here and in the engine (outside/mod.rs asks the same list)', () => {
  const asked: [string, boolean][] = [
    ['sites/card/index.html', true],
    ['./sites/card/index.html', true],
    ['sites/out/index.html', true],
    ['output/index.html', true],
    ['out/card/index.html', false],
    ['Out/card/index.html', false],
    ['./out/card/index.html', false],
    ['https://example.com/', false],
    ['HTTP://example.com/', false],
  ];
  for (const [src, want] of asked) assert.equal(pageKept(src), want, src);
});

test('a kept page frame is handed in from its file, a missing one is asked for once, and the folder is told once', async () => {
  const asked: { op: string; name?: string }[] = [];
  const ask = async (req: Ask): Promise<Answered> => {
    asked.push({ op: req.op as string, name: req.name as string | undefined });
    if (req.op === 'outsideKept') return { answer: req.name === `${'b'.repeat(32)}.rgba.z` ? { miss: 'corrupt' } : {} };
    return { answer: {} };
  };
  const fetched: string[] = [];
  globalThis.fetch = (async (input: string | URL) => {
    const u = new URL(String(input));
    fetched.push(u.pathname);
    if (u.pathname === '/api/page-folder') return new Response(JSON.stringify({ hash: 'c'.repeat(32) }));
    if (u.pathname === `/baked/pages/${'a'.repeat(32)}.rgba.z` || u.pathname === `/baked/pages/${'b'.repeat(32)}.rgba.z`)
      return new Response(new Uint8Array([1]));
    return new Response('not baked', { status: 404 });
  }) as typeof fetch;
  const p = pageFrames(ask, 'http://stage/');
  const page = (frame: number, names: string[]): PageWanted => ({
    key: 'card.html#0',
    src: 'card.html',
    t: frame / 30,
    frame,
    fps: 30,
    css: [10, 10],
    scale: 1,
    width: 10,
    height: 10,
    names,
    owed: true,
  });
  // no names yet: nothing to look for; the folder is hashed and told
  assert.deepEqual(await p.fromKept([page(0, [])]), []);
  await new Promise((r) => setTimeout(r, 10));
  assert.ok(asked.some((a) => a.op === 'pageFolders'));
  // kept: handed in
  assert.deepEqual(await p.fromKept([page(1, ['a'.repeat(32)])]), [{ key: 'card.html#0', frame: 1 }]);
  // damaged: a miss, drawn instead; not kept: looked for once
  assert.deepEqual(await p.fromKept([page(2, ['b'.repeat(32)])]), []);
  assert.deepEqual(await p.fromKept([page(3, ['d'.repeat(32)])]), []);
  assert.deepEqual(await p.fromKept([page(3, ['d'.repeat(32)])]), []);
  assert.equal(fetched.filter((f) => f.includes('d'.repeat(32))).length, 1);
  assert.equal(fetched.filter((f) => f === '/api/page-folder').length, 1);
  const web = pageFrames(ask, 'http://stage/', true);
  const isolated = page(1, ['a'.repeat(32), 'd'.repeat(32)]);
  assert.deepEqual(await web.fromKept([isolated]), []);
  assert.equal(fetched.filter((f) => f.includes('a'.repeat(32))).length, 1);
  web.forget();
  await web.fromKept([isolated]);
  assert.equal(fetched.filter((f) => f.includes('d'.repeat(32))).length, 3);
});
