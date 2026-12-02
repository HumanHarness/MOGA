// Settings' 版本与更新 row on the web target, which never updates: it says so and offers no check.
// nsh test --target web test/update.test.tsx (against a running `moga serve`)
import { open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`update row ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-update', { timeout: 5000 });
    await app.waitFor('text:这份不会自动更新（开发运行或网页版）', { timeout: 5000 });
    await app.scroll('id:settings', 1400);
    await app.wait(400);
    await app.screenshot(`../out/studio-nsh/update-${colorScheme}.png`);
  });
}
