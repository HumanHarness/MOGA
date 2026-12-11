import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { tmpProject } from './helpers.ts';
import { doc } from './presentation-deck-fixture.ts';
import { test } from './slow-test.ts';

test('HTML deck runs the live text motion offline, holds on each page and flips independently', async () => {
  const dir = tmpProject();
  await fs.writeFile(path.join(dir, 'compositions', 'deck.json'), JSON.stringify(doc));
  const result = (await registry.run('export_html', { composition: 'deck' }, createContext(dir))) as { out: string; pages: unknown[] };
  assert.equal(result.pages.length, 2);
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ offline: true, reducedMotion: 'reduce' });
    const errors: string[] = [];
    const remote: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) remote.push(r.url());
    });
    await page.goto(pathToFileURL(path.join(dir, result.out)).href);
    await page.waitForFunction(() => document.getElementById('deck-window')?.dataset.page === '1');
    assert.equal(await page.locator('video').count(), 0);
    assert.equal(await page.locator('#stage').getAttribute('data-frame'), '39');
    const title = page.locator('[data-layer="moving-title"]');
    const x = () => title.evaluate((e) => (e as HTMLElement).style.transform);
    const end = await x();
    await page.locator('#deck-window').press('r');
    await page.waitForFunction(
      () => Number(document.getElementById('stage')?.dataset.frame) > 1 && Number(document.getElementById('stage')?.dataset.frame) < 15,
    );
    assert.notEqual(await x(), end, 'live stage positions actually change');
    await page.waitForFunction(() => document.getElementById('stage')?.dataset.frame === '39');
    assert.equal(await x(), end);
    assert.equal(await page.locator('#deck-window').getAttribute('data-page'), '1');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.locator('#deck-window').getAttribute('data-page'), '2');
    assert.equal(await page.locator('#stage').getAttribute('data-frame'), '79');
    assert.equal(await page.locator('[data-layer="second-title"]').textContent(), '第二页保持到翻页');
    await page.locator('#deck-window').press('ArrowLeft');
    assert.equal(await page.locator('#deck-window').getAttribute('data-page'), '1');
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
    assert.equal(await page.evaluate(() => 'injected' in window), false);
  } finally {
    await browser.close();
  }
});
