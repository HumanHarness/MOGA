// Pictures of a request sent to another device whose outcome is unknown (重新执行 / 放弃) and of one whose result was
// not written, light and dark. nsh test --target web test/ask-unknown.test.tsx, against a running `moga serve`
import { open, test } from 'nsh/test';
const ZH = JSON.stringify({ ui: 'zh-CN' });
for (const colorScheme of ['light', 'dark'] as const) {
  test(`unknown ask ${colorScheme}`, async () => {
    const app = await open('./ask-unknown-entry.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('text:新对话', { timeout: 20000 });
    await app.wait(1000);
    await app.keyboard.press('f6');
    await app.waitFor('id:ask-unknown', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(`../out/pr/ask-unknown-${colorScheme}.png`);
  });
}
