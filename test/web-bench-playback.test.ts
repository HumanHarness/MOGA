import assert from 'node:assert/strict';
import test from 'node:test';
import { observePlayback, playbackMetrics } from '../scripts/bench-playback.ts';
import { launchChromium } from './web-chromium.ts';

test('the benchmark sees a still decoded before insertion and refuses a hidden track', async (t) => {
  const browser = await launchChromium();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://stage.test/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="blue"/></svg>',
    }),
  );
  await page.setContent(`
    <div data-layer="t0"><img></div>
    <div data-layer="t1" hidden><img></div>
    <div data-layer="t2" style="visibility:hidden"><img></div>
    <div data-layer="t3" style="opacity:0"><img></div>
  `);
  await page.evaluate(async () => {
    const replacements = await Promise.all(
      Array.from(document.images, async (img, i) => {
        const next = new Image();
        next.src = 'https://stage.test/footage?n=' + (i + 1);
        await next.decode();
        return () => img.replaceWith(next);
      }),
    );
    Object.assign(window, {
      MOGA: {
        play() {
          setTimeout(() => replacements.forEach((show) => show()), 0);
        },
      },
    });
  });
  const r = await page.evaluate(observePlayback, { secs: 0.15, fps: 30 });
  assert.deepEqual(r.shown, { t0: 1 });
  assert.equal(r.lag.length, 1);
  assert.throws(() => playbackMetrics('four layers', 4, 30, r), /no frames shown on t1, t2, t3/);
});
