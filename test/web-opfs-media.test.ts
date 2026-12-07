// A large media file in the web version stays in browser storage (DP9, web/src/store.ts, web/src/node/handles.ts): the
// engine's worker reads it through its OPFS handle a range at a time, where it used to hold every byte in memory. It is
// left there once the mirror has written it, and when a project is read from storage after a reload; served whole or
// by range, its bytes are the file's.
// Builds the tab like web-boot.test.ts (MOGA_WEB_DIST reuses one).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium, type Page } from 'playwright';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-opfs-'));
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

// CHROMIUM=<path> picks the browser (one Playwright did not install)
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
after(() => browser.close());

const inStorage = async (page: Page) => {
  const w = page.workers().find((x) => /engine-worker/.test(x.url()));
  return w ? await w.evaluate(() => (globalThis as { mogaInStorage?: () => string[] }).mogaInStorage?.() ?? []) : null;
};
/** What the tab serves of the file: its size and a hash, whole and of a range. */
const served = (page: Page) =>
  page.evaluate(async () => {
    const hash = async (b: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');
    const whole = await (await fetch('/media/long.wav', { cache: 'no-store' })).arrayBuffer();
    const part = await (await fetch('/media/long.wav', { cache: 'no-store', headers: { range: 'bytes=1000-1999' } })).arrayBuffer();
    return { size: whole.byteLength, whole: await hash(whole), part: await hash(part), partOfWhole: await hash(whole.slice(1000, 2000)) };
  });

test('a large media file is read from browser storage, not kept in memory, before and after a reload', { timeout: 180_000 }, async () => {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
  const made = await page.evaluate(async () => {
    // about 2 MB: a minute of 16 kHz mono 16-bit sound
    const rate = 16000,
      n = rate * 64;
    const wav = new DataView(new ArrayBuffer(44 + n * 2));
    const text = (at: number, s: string) => [...s].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
    text(0, 'RIFF');
    wav.setUint32(4, 36 + n * 2, true);
    text(8, 'WAVEfmt ');
    wav.setUint32(16, 16, true);
    wav.setUint16(20, 1, true);
    wav.setUint16(22, 1, true);
    wav.setUint32(24, rate, true);
    wav.setUint32(28, rate * 2, true);
    wav.setUint16(32, 2, true);
    wav.setUint16(34, 16, true);
    text(36, 'data');
    wav.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) wav.setInt16(44 + i * 2, Math.round(6000 * Math.sin((2 * Math.PI * 330 * i) / rate)), true);
    const bytes = new Uint8Array(wav.buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const r = await (
      await fetch('/api/ops/import_file', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'long.wav', data: btoa(bin) }),
      })
    ).json();
    return { ok: r.ok, path: r.result?.path, size: bytes.length };
  });
  assert.ok(made.ok, JSON.stringify(made));
  assert.match(String(made.path), /media\/long\.wav$/);
  const first = await served(page);
  assert.equal(first.size, made.size);
  assert.equal(first.part, first.partOfWhole);
  // once the mirror has written it, its bytes leave memory
  let held: string[] | null = null;
  for (let i = 0; i < 100; i++) {
    held = await inStorage(page);
    if (held?.some((p) => p.endsWith('/media/long.wav'))) break;
    await page.waitForTimeout(100);
  }
  assert.ok(
    held?.some((p) => p.endsWith('/media/long.wav')),
    `in storage: ${JSON.stringify(held)}`,
  );
  assert.deepEqual(await served(page), first);

  // a reload reads the project from storage: the file stays there
  await page.reload();
  await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
  assert.deepEqual(await served(page), first);
  held = await inStorage(page);
  assert.ok(
    held?.some((p) => p.endsWith('/media/long.wav')),
    `after a reload, in storage: ${JSON.stringify(held)}`,
  );
  // its facts are read through the handle too (ffprobe's stand-in, web/src/media.ts)
  const info = await page.evaluate(
    async () => await (await fetch('/api/ops/list_media', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json(),
  );
  assert.ok(JSON.stringify(info).includes('long.wav'), JSON.stringify(info).slice(0, 400));
  assert.deepEqual(errors, []);
});
