// 历史's rows, one line each: who as the badge, what, the elements it changed, when.
// nsh test --target web test/history-rows.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`history rows (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    if (!app.shows('id:history')) await app.press('id:rail-history');
    await app.waitFor('id:history >> text:结尾 logo 放大到 260，看得清', { timeout: 15000 });
    await app.wait(1200);
    // the step names the elements it changed, and no confidence is shown
    expect(app.texts().includes('logo')).toBe(true);
    expect(app.texts().includes('低置信')).toBe(false);
    await app.screenshot(out(`history-rows-${colorScheme}`));
  }, 60000);
