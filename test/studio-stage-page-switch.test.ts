// pnpm studio:web && node --test --test-force-exit test/studio-stage-page-switch.test.ts
//
// Opening a TSX composition in the Studio served to a browser switches the preview's web view from the DOM stage
// (stage.html, fetched while the file is still being read) to the engine's page (engine-stage.html). Until the new
// page's HTML arrives the web view still holds the DOM stage, which starts and says hello. That page cannot draw a TSX
// file: handed its load, it asked for a composition named "" and the preview failed with `not found: invalid
// composition name ""`. The engine page's HTML is held back here so the DOM stage always says hello first.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { serveDesktop } from '../scripts/ui-perf/studio.ts';

const REPO = path.resolve(import.meta.dirname, '..');

test('a TSX composition is never handed to the DOM stage the preview is leaving', { timeout: 180_000 }, async (t) => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-page-switch-'));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  fs.mkdirSync(path.join(project, 'compositions'));
  fs.writeFileSync(path.join(project, 'moga.json'), JSON.stringify({ name: 'Page switch check' }));
  fs.copyFileSync(path.join(REPO, 'examples/camera-pad/pulse.tsx'), path.join(project, 'compositions/pulse.tsx'));
  const { base, close } = await serveDesktop(project);
  // the sandboxed stage frame's requests are seen only outside its own process
  const browser = await chromium.launch({ args: ['--disable-features=IsolateSandboxedIframes'] });
  t.after(async () => {
    await browser.close();
    await close();
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const domStarted = new Promise<void>((ok) =>
    context.on('request', (r) => {
      if (new URL(r.url()).pathname.endsWith('/runtime/host.ts')) ok();
    }),
  );
  const stageAsks: string[] = [];
  context.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname.endsWith('/api/stage')) stageAsks.push(u.search);
  });
  let held = false;
  await context.route('**/runtime/engine-stage.html', async (route) => {
    // the DOM stage starts and says hello before the engine's page arrives
    await domStarted;
    await new Promise((ok) => setTimeout(ok, 2500));
    held = true;
    await route.continue();
  });
  const page = await context.newPage();
  await page.goto(base);
  await page.getByText('Page switch check', { exact: true }).first().click({ timeout: 120_000 });
  await page.waitForTimeout(8000);
  assert.ok(held, 'the preview asked for the engine page');
  assert.deepEqual(
    stageAsks.filter((q) => !/[?&](composition|asset)=[^&]/.test(q)),
    [],
    'no stage page asked for a document that names nothing',
  );
  assert.doesNotMatch(await page.locator('body').innerText(), /invalid composition name/);
});
