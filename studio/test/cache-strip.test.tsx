// With the seeded teaser served on :8790 and the native extension built, run the pinned
// headless host from studio with "nsh test test/cache-strip.test.tsx".
import { expect, open, test } from 'nsh/test';

for (const colorScheme of ['light', 'dark'] as const)
  test(`the native preview reports both cache lanes after playing (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1600,
      height: 1000,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.press('id:rail-timeline');
    await app.waitFor('id:timeline-range-bar', { timeout: 10000 });
    await app.press('id:play');
    await app.wait(1500);
    await app.press('id:play');
    for (const lane of ['memory', 'disk']) {
      const selector = `id:timeline-cache-${lane}`;
      await app.waitFor(selector, { timeout: 20000 });
      expect(app.layout(selector)!.width).toBeGreaterThan(0);
    }
    await app.screenshot(`../out/studio-nsh/cache-strip-${colorScheme}.png`);
  }, 90000);
