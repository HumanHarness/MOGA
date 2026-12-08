import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Browser } from 'playwright';

export async function verifyOfflineDeck(browser: Browser, base: string, tmp: string): Promise<void> {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.goto(base);
    await page.waitForFunction(() => !!(globalThis as { mogaInPage?: boolean }).mogaInPage && !!navigator.serviceWorker.controller);
    const html = await page.evaluate(async () => {
      const op = async (name: string, input: object) => {
        const answer = await (
          await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })
        ).json();
        if (!answer.ok) throw new Error(answer.error);
        return answer.result;
      };
      const section = (id: string, start: number, end: number) => ({
        id,
        type: 'composition',
        start,
        end,
        elements: [{ id: id + '-title', type: 'text', props: { text: id, x: 320, y: 180, w: 300, fontSize: 40 } }],
      });
      await op('put_composition', {
        name: 'browser-deck',
        composition: {
          version: 2,
          meta: { width: 640, height: 360, fps: 20, duration: 2 },
          elements: [section('first-page', 0, 1), section('second-page', 1, 2)],
        },
      });
      const result = await op('export_html', { composition: 'browser-deck', out: 'out/browser-deck.html' });
      if (result.pages.length !== 2) throw new Error('Unexpected page count');
      const file = await fetch('/files/browser-deck.html');
      if (!file.ok) throw new Error('HTML download returned ' + file.status);
      return file.text();
    });
    assert.doesNotMatch(html, /<video\b|data:video\//);
    const saved = path.join(tmp, 'browser-deck.html');
    fs.writeFileSync(saved, html);
    await context.setOffline(true);
    await page.goto(new URL('file://' + saved).href);
    await page.waitForFunction(() => document.getElementById('deck-page')?.textContent === '1 / 2');
    await page.locator('#deck-next').click();
    assert.equal(await page.locator('#deck-page').textContent(), '2 / 2');
    assert.equal(await page.locator('[data-layer="second-page-title"]').textContent(), 'second-page');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
