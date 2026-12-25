// The frames the engine preview bakes in the web version stay in browser storage (web/src/store.ts keepCold): served
// whole as the preview plays them (web/src/serve-baked.ts), never held in the tab's memory, however small; after a
// reload they are read from storage again. Builds the tab like web-boot.test.ts (MOGA_WEB_DIST reuses one).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import type { Page } from 'playwright';
import { encodeFrame } from '../ops/preview-rgba.ts';
import { launchChromium } from './web-chromium.ts';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-bake-cold-'));
const real = process.env.MOGA_WEB_DIST;
const dist = real ? path.resolve(real) : path.join(tmp, 'dist');
if (!real) {
  const app = path.join(tmp, 'studio', 'stand-in');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(
    path.join(app, 'index.html'),
    '<!doctype html><html lang="en"><head><title>stand-in</title></head><body><script type="module" src="nsh-start.0123456789abcdef.js"></script></body></html>',
  );
  fs.writeFileSync(path.join(app, 'nsh-start.0123456789abcdef.js'), '');
  process.env.MOGA_WEB_STUDIO = path.join(tmp, 'studio');
  await build({ configFile: path.join(repo, 'web/vite.config.ts'), logLevel: 'error', build: { outDir: dist } });
}
const server = await preview({
  configFile: path.join(repo, 'web/vite.config.ts'),
  logLevel: 'error',
  build: { outDir: dist },
  preview: { port: 0, host: '127.0.0.1' },
});
const base = server.resolvedUrls!.local[0]!;
after(async () => {
  await server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const browser = await launchChromium();
after(() => browser.close());

const inStorage = async (page: Page) => {
  const w = page.workers().find((x) => /engine-worker/.test(x.url()));
  return w ? await w.evaluate(() => (globalThis as { mogaInStorage?: () => string[] }).mogaInStorage?.() ?? []) : null;
};
const NAMES = ['0123456789abcdef0123456789abcdef.rgba.z', 'fedcba9876543210fedcba9876543210.rgba.z'];
/** Each baked frame's size and hash, as the preview reads it. */
const frames = (page: Page) =>
  page.evaluate(async (names) => {
    const hash = async (b: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');
    const out: Record<string, unknown> = {};
    for (const n of names) {
      const r = await fetch(`/baked/engine/${n}`, { cache: 'no-store' });
      const b = await r.arrayBuffer();
      out[n] = { status: r.status, size: b.byteLength, hash: await hash(b) };
    }
    return out;
  }, NAMES);

test('baked frames stay in browser storage, before and after a reload', { timeout: 180_000 }, async () => {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
  // a small media file, as a visit left it in storage: the names of baked frames take its time
  const stamp = () => page.evaluate(async () => ((await (await fetch('/api/baked-stamp')).json()) as { stamp: string }).stamp);
  const none = await stamp();
  await page.evaluate(async () => {
    let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('moga');
    for (const part of ['project', 'media']) dir = await dir.getDirectoryHandle(part, { create: true });
    const w = await (await dir.getFileHandle('dot.png', { create: true })).createWritable();
    await w.write(new Uint8Array(100));
    await w.close();
  });
  await page.reload();
  await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
  const stamped = await stamp();
  assert.notEqual(stamped, none);
  // as runtime/engine-bake.ts puts them: the bytes are the server's to keep, not to read
  const put = await page.evaluate(async (names) => {
    const out: number[] = [];
    for (const [i, n] of names.entries()) {
      const body = new Uint8Array(4096 * (i + 1)).map((_, k) => (k * 31 + i) & 255);
      out.push((await fetch(`/baked/engine/${n}`, { method: 'PUT', body })).status);
    }
    out.push((await fetch('/baked/engine/not-a-key.rgba.z')).status);
    return out;
  }, NAMES);
  assert.deepEqual(put, [204, 204, 404]);
  // once the mirror has written them, their bytes leave memory, however small
  const baked = (held: string[] | null) => (held ?? []).filter((p) => /\/out\/baked\/engine\/[0-9a-f]{32}\.rgba\.z$/.test(p));
  let held: string[] | null = null;
  for (let i = 0; i < 100 && baked(held).length < 2; i++) {
    await page.waitForTimeout(100);
    held = await inStorage(page);
  }
  assert.equal(baked(held).length, 2, `in storage: ${JSON.stringify(held)}`);
  const first = await frames(page);
  const metadata = () =>
    page.evaluate(async (name) => {
      const out = [];
      for (const key of [name, '0'.repeat(32) + '.rgba.z']) {
        for (const method of ['HEAD', 'GET']) {
          const r = await fetch('/baked/engine/' + key, { method });
          out.push([r.status, r.headers.get('cache-control'), r.headers.get('content-length'), (await r.arrayBuffer()).byteLength]);
        }
      }
      return out;
    }, NAMES[0]!);
  const firstMetadata = await metadata();
  assert.deepEqual(firstMetadata, [
    [200, 'no-store', '4096', 0],
    [200, 'no-store', '4096', 4096],
    [404, 'no-store', null, 0],
    [404, 'no-store', null, 9],
  ]);
  for (const [i, f] of Object.values(first).entries())
    assert.deepEqual([(f as { status: number }).status, (f as { size: number }).size], [200, 4096 * (i + 1)]);

  await page.reload();
  await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
  // the project's files come in when it is opened again: a request for them reads it
  assert.deepEqual(await frames(page), first);
  assert.deepEqual(await metadata(), firstMetadata);
  assert.equal(await stamp(), stamped, 'a reload gives the files no other time, so the frames keep their names (#2899)');
  assert.equal(baked(await inStorage(page)).length, 2, 'after a reload, still in storage');
  // A second writer can shorten the OPFS file after the worker cached its size.
  const short = await page.evaluate(
    async ({ path, name }) => {
      let dir = await navigator.storage.getDirectory();
      for (const part of path.split('/').filter(Boolean).slice(0, -1)) dir = await dir.getDirectoryHandle(part);
      const handle = await dir.getFileHandle(name);
      const original = await (await handle.getFile()).arrayBuffer();
      const replace = async (data: ArrayBuffer) => {
        const w = await handle.createWritable();
        await w.write(data);
        await w.close();
      };
      const url = '/baked/engine/' + name;
      try {
        await replace(original.slice(0, -1));
        const head = await fetch(url, { method: 'HEAD' });
        const r = await fetch(url);
        return [head.status, head.headers.get('content-length'), r.status, r.headers.get('content-length'), (await r.arrayBuffer()).byteLength];
      } finally {
        await replace(original);
      }
    },
    { path: baked(held).find((p) => p.endsWith(NAMES[0]!))!, name: NAMES[0]! },
  );
  assert.deepEqual(short.slice(0, 4), [200, '4096', 500, null]);
  assert.notEqual(short[4], 4095);
  assert.deepEqual(await frames(page), first);
  assert.deepEqual(errors, []);
});

test('a confirmed project write replaces an old file in both caches across a cold reload', { timeout: 180_000 }, async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  const open = async () => {
    await page.goto(base);
    await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
  };
  await open();
  const expected: Record<string, number[]> = {};
  for (const [i, kind] of ['engine', 'pages'].entries()) {
    const file = (i + 2).toString().repeat(32) + '.rgba.z';
    const path = '/baked/' + kind + '/' + file;
    const old = [...(await encodeFrame(file, Buffer.alloc(4096, 7), 32))];
    const fresh = [...(await encodeFrame(file, Buffer.alloc(4096, 8), 32))];
    expected[path] = fresh;
    const result = await page.evaluate(
      async ({ path, old, fresh }) => {
        const put = async (body: number[]) => (await fetch(path, { method: 'PUT', headers: { 'x-moga-frame': 'confirm' }, body: new Uint8Array(body) })).status;
        const a = await put(old);
        const stale = await fetch(path, { cache: 'no-store' });
        const b = await put(fresh);
        const bad = await put(old.slice(0, -1));
        return [a, stale.status, [...new Uint8Array(await stale.arrayBuffer())], b, bad];
      },
      { path, old, fresh },
    );
    assert.deepEqual(result, [204, 200, old, 204, 507]);
  }
  await page.goto('about:blank');
  await open();
  for (const [path, bytes] of Object.entries(expected)) {
    const read = await page.evaluate(async (p) => {
      const r = await fetch(p, { cache: 'no-store' });
      return [r.status, [...new Uint8Array(await r.arrayBuffer())]];
    }, path);
    assert.deepEqual(read, [200, bytes]);
  }
});

test('a frame write that is not a whole frame of this project reaches no file', { timeout: 180_000 }, async (t) => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.goto(base);
  await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
  const key = 'a'.repeat(32);
  const file = key + '.rgba.z';
  const frame = [...(await encodeFrame(file, Buffer.alloc(4096, 7), 32))];
  /** Every file in browser storage that a write below could have made. */
  const kept = () =>
    page.evaluate(async (key) => {
      const out: string[] = [];
      const walk = async (d: FileSystemDirectoryHandle, at: string) => {
        for await (const [name, h] of d as unknown as AsyncIterable<[string, FileSystemHandle]>) {
          if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${at}/${name}`);
          else if (name.toLowerCase().includes(key.slice(0, 31)) || at.includes('/baked')) out.push(`${at}/${name}`);
        }
      };
      await walk(await navigator.storage.getDirectory(), '');
      return out.sort();
    }, key);
  const put = (path: string, method = 'PUT', bytes: number[] | number = frame) =>
    page.evaluate(
      async ({ path, method, bytes }) => {
        const body = typeof bytes === 'number' ? new Uint8Array(bytes) : new Uint8Array(bytes);
        return (await fetch(path, { method, headers: { 'x-moga-frame': 'confirm' }, body })).status;
      },
      { path, method, bytes },
    );
  assert.deepEqual(await kept(), []);
  const paths = [
    `/baked/engine/..%2f..%2f${file}`,
    `/baked/engine/%2e%2e/${file}`,
    `/baked/engine/../../media/${file}`,
    `/baked/${file}`,
    `/baked/other/${file}`,
    `/out/baked/engine/${file}`,
    `/media/${file}`,
    `/compositions/${file}`,
    `/baked/engine/${file}?x=1`,
    `/baked/engine/${key.slice(1)}.rgba.z`,
    `/baked/engine/${key}a.rgba.z`,
    `/baked/engine/${key.toUpperCase()}.rgba.z`,
    `/baked/engine/${key.slice(1)}g.rgba.z`,
    `/baked/engine/${key}.tsx`,
    `/p/pffffffffff/baked/engine/${file}`,
  ];
  for (const p of paths) assert.ok((await put(p)) >= 400, p);
  for (const method of ['POST', 'DELETE', 'PATCH']) assert.ok((await put(`/baked/engine/${file}`, method)) >= 400, method);
  assert.ok((await put(`/baked/engine/${file}`, 'PUT', 64 * 2 ** 20 + 1)) >= 400, 'too large');
  assert.ok((await put(`/baked/engine/${file}`, 'PUT', 4096)) >= 400, 'not a frame');
  assert.ok((await put(`/baked/engine/${'b'.repeat(32)}.rgba.z`)) >= 400, "another frame's name");
  assert.deepEqual(await kept(), []);
  // the same frame under its own name is kept
  assert.equal(await put(`/baked/engine/${file}`), 204);
  assert.equal((await kept()).length, 1);
});
