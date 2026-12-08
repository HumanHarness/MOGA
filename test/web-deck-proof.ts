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
    await page.waitForFunction(() => document.getElementById('deck-window')?.dataset.page === '1');
    assert.equal(await page.locator('body > :not(script)').count(), 1, 'only the composition occupies the document');
    assert.equal(await page.locator('nav, footer, #deck-page').count(), 0);
    assert.equal(await page.locator('#deck-window').evaluate((e) => e.clientHeight), await page.evaluate(() => innerHeight));
    await page.locator('#deck-window').press('ArrowRight');
    assert.equal(await page.locator('#deck-window').getAttribute('data-page'), '2');
    assert.equal(await page.locator('[data-layer="second-page-title"]').textContent(), 'second-page');
    await page.keyboard.press('ArrowUp');
    assert.equal(await page.locator('#deck-window').getAttribute('data-page'), '1');
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    const swipe = async (x: number, y: number, dx: number, dy: number) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y: y + dy }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await swipe(250, 250, -100, 0);
    assert.equal(await page.locator('#deck-window').getAttribute('data-page'), '2');
    await swipe(250, 250, 0, 100);
    assert.equal(await page.locator('#deck-window').getAttribute('data-page'), '1');
    assert.equal(await page.locator('#deck-window').getAttribute('data-playing'), 'false', 'swiping does not also tap to play');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
