// The snack bar while the desktop app downloads Chromium for live <Html> pages (studio/features/chromium.ts).
// nsh test --target web test/chromium-shots.test.tsx (against `moga serve` with MOGA_DESKTOP=1 and an empty MOGA home)
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`chromium download ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.wait(2000);
    // the first ask for pages (made from the shell meanwhile) starts the download
    await app.wait(6000);
    await app.screenshot(`../out/pr/chromium-downloading-${colorScheme}.png`);
  });
}
