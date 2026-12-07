// Pictures of live sync's notices for an offline edit that overwrote a newer value, light and dark.
// nsh test --target web test/over-notice.test.tsx, against a running `moga serve`
import { open, test } from 'nsh/test';
const ZH = JSON.stringify({ ui: 'zh-CN' });
for (const colorScheme of ['light', 'dark'] as const) {
  test(`overwrite notices ${colorScheme}`, async () => {
    const app = await open('./over-notice-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage-ready', { timeout: 30000 });
    await app.wait(2500);
    await app.screenshot(`../out/pr/over-before-${colorScheme}.png`);
    await app.drag('id:rail-chat', { x: 0, y: 0 });
    await app.keyboard.press('f6');
    await app.waitFor('id:notice', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(`../out/pr/over-here-${colorScheme}.png`);
    await app.keyboard.press('f7');
    await app.wait(1200);
    await app.screenshot(`../out/pr/over-there-${colorScheme}.png`);
  });
}
