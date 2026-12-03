// The web Studio starts (DP9): the tab's build is made and opened in Chromium, and MOGA must answer the Studio, a change
// included. A Node module the build has no browser version of breaks the page as it loads, before anything is drawn (a
// white screen: node:async_hooks in #226), and nothing else in the checks loads the page. Without nsh (CI) the packaged
// Studio is a stand-in that asks MOGA what the real one asks first; MOGA_WEB_DIST=web/dist opens a full `pnpm web:build`.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-boot-'));
const real = process.env.MOGA_WEB_DIST;
const dist = real ? path.resolve(real) : path.join(tmp, 'dist');

if (!real) {
  // the stand-in Studio: the packaged page's shape (vite.config.ts studioPage reads its nsh-start script), and a start
  // script that draws the splash's mark, then lists the compositions and makes one, as a person's first step does
  const app = path.join(tmp, 'studio', 'stand-in');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(
    path.join(app, 'index.html'),
    '<!doctype html><html lang="en"><head><title>stand-in</title><link rel="manifest" href="/manifest.json"></head><body><script type="module" src="nsh-start.0123456789abcdef.js"></script></body></html>',
  );
  fs.writeFileSync(
    path.join(app, 'nsh-start.0123456789abcdef.js'),
    `document.body.insertAdjacentHTML('beforeend', '<div class="nsh-root"><canvas data-testid="splash-logo" width="10" height="10"></canvas></div>');
const op = async (name, input) => (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
globalThis.standIn = (async () => ({ before: await op('list_compositions', {}), made: await op('new_composition', { name: 'boot-check' }), after: await op('list_compositions', {}) }))();
`,
  );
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
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  await server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('the web Studio starts: MOGA runs in the tab, the Studio takes over, and a change goes through', { timeout: 120_000 }, async () => {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  try {
    await page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true && !!document.querySelector('.nsh-root'), null, {
      timeout: 90_000,
    });
  } catch {
    const step = await page.evaluate(() => document.getElementById('moga-boot-log')?.textContent?.trim());
    assert.fail(`the page never started the Studio (the loading tile says "${step}"); errors: ${errors.join(' | ') || 'none'}`);
  }
  if (!real) {
    type Answer = { ok: boolean; result?: { name: string }[]; error?: string };
    const r = (await page.evaluate(() => (globalThis as unknown as { standIn: Promise<unknown> }).standIn)) as Record<'before' | 'made' | 'after', Answer>;
    assert.ok(r.before.ok, r.before.error);
    assert.ok(r.made.ok, r.made.error);
    assert.ok(
      r.after.result?.some((c) => c.name === 'boot-check'),
      JSON.stringify(r.after),
    );
  }
  assert.deepEqual(errors, []);
});

test('a hard reload (Shift+F5) starts too: the page loaded past the service worker asks it to take over', { timeout: 120_000 }, async () => {
  const page = await browser.newPage();
  const started = () =>
    page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true && !!navigator.serviceWorker.controller, null, {
      timeout: 60_000,
    });
  await page.goto(base);
  await started();
  // what Shift+F5 does: the page and everything it loads bypass the cache and the service worker
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Page.reload', { ignoreCache: true });
  await page.waitForLoadState('load');
  try {
    await started();
  } catch {
    const step = await page.evaluate(() => document.getElementById('moga-boot-log')?.textContent?.trim());
    assert.fail(`after a hard reload the page never started the Studio (the loading tile says "${step}")`);
  }
});
