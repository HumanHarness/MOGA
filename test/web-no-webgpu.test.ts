// A browser without WebGPU (DP9, docs/decisions/web.md row 19): the page checks for an adapter before the Studio loads,
// and without one names the browsers that draw MOGA instead of opening a Studio that draws nothing. Chromium without its
// software WebGPU, on a machine with no GPU, hands out no adapter, as a browser with WebGPU off or blocked does. Builds
// the tab like web-boot.test.ts (MOGA_WEB_DIST reuses one).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-no-webgpu-'));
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

test('a browser without WebGPU is told which browsers work, and the Studio does not start', { timeout: 60_000 }, async () => {
  const plain = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  try {
    const page = await plain.newPage();
    const asked: string[] = [];
    page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    await page.goto(base);
    await page.waitForSelector('#moga-boot-log[data-no-webgpu]', { timeout: 30_000 });
    const said = await page.locator('#moga-boot-log').innerText();
    assert.match(said, /WebGPU/);
    assert.match(said, /Chrome/);
    assert.match(said, /Safari 26/);
    assert.equal(await page.locator('#moga-boot-reload').isHidden(), true);
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => (globalThis as { mogaInPage?: boolean }).mogaInPage), undefined);
    assert.ok(!asked.some((p) => /nsh-start/.test(p)), `the Studio was asked for: ${asked.join(', ')}`);
  } finally {
    await plain.close();
  }
});
