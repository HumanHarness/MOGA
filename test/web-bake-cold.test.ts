// The preview's baked seconds in the web version stay in browser storage (web/src/store.ts keepCold): served by range
// as the preview plays them (web/src/serve-baked.ts), never held in the tab's memory, however small; after a reload
// they are read from storage again. Builds the tab like web-boot.test.ts (MOGA_WEB_DIST reuses one).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium, type Page } from 'playwright';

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

// CHROMIUM=<path> picks the browser (one Playwright did not install)
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
after(() => browser.close());

const inStorage = async (page: Page) => {
  const w = page.workers().find((x) => /engine-worker/.test(x.url()));
  return w ? await w.evaluate(() => (globalThis as { mogaInStorage?: () => string[] }).mogaInStorage?.() ?? []) : null;
};
/** Each baked second's size and hash, whole and of its first sample (as the preview reads it), and its index. */
const seconds = (page: Page) =>
  page.evaluate(async () => {
    const hash = async (b: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('');
    const ix = await (await fetch('/baked/index.json', { cache: 'no-store' })).json();
    const out: Record<string, unknown> = {};
    for (const seg of ix.segments as string[]) {
      const src = encodeURIComponent(`out/baked/${seg}.mp4`);
      const clip = await (await fetch(`/footage?src=${src}&fps=30&index`, { cache: 'no-store' })).json();
      const whole = await (await fetch(`/baked/${seg}.mp4`, { cache: 'no-store' })).arrayBuffer();
      const s = clip.samples[0];
      const part = await (
        await fetch(`/footage?src=${src}&fps=30&bytes`, { cache: 'no-store', headers: { range: `bytes=${s.o}-${s.o + s.s - 1}` } })
      ).arrayBuffer();
      out[seg] = {
        size: whole.byteLength,
        whole: await hash(whole),
        part: await hash(part),
        partOfWhole: await hash(whole.slice(s.o, s.o + s.s)),
        samples: clip.samples.length,
      };
    }
    return out;
  });

test('baked seconds stay in browser storage, read a range at a time, before and after a reload', { timeout: 180_000 }, async () => {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
  const bake = await page.evaluate(async () => {
    const op = async (name: string, input: unknown) =>
      (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
    await op('put_composition', {
      name: 'cold',
      composition: {
        version: 2,
        meta: { width: 320, height: 180, fps: 30, duration: 2, background: '#ffffff', theme: 'light' },
        elements: [{ id: 'box', type: 'shape', start: 0, end: 2, props: { x: 40, y: 60, w: 80, h: 60, fill: '#3366ff' } }],
      },
    });
    return op('bake', { composition: 'cold', theme: 'light' });
  });
  assert.ok(bake.ok, JSON.stringify(bake).slice(0, 300));
  // once the mirror has written them, their bytes leave memory, however small
  const baked = (held: string[] | null) => (held ?? []).filter((p) => /\/out\/baked\/.+\.mp4$/.test(p));
  let held: string[] | null = null;
  for (let i = 0; i < 100 && baked(held).length < 2; i++) {
    await page.waitForTimeout(100);
    held = await inStorage(page);
  }
  assert.equal(baked(held).length, 2, `in storage: ${JSON.stringify(held)}`);
  const first = await seconds(page);
  assert.equal(Object.keys(first).length, 2);
  for (const s of Object.values(first) as { part: string; partOfWhole: string; size: number }[]) {
    assert.ok(s.size > 0);
    assert.equal(s.part, s.partOfWhole);
  }

  await page.reload();
  await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 90_000 });
  // the project's files come in when it is opened again: a request for them reads it
  assert.deepEqual(await seconds(page), first);
  assert.equal(baked(await inStorage(page)).length, 2, 'after a reload, still in storage');
  assert.deepEqual(errors, []);
});
