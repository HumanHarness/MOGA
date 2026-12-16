// The Exports panel with a composition written in TSX in front (its tab opens compositions/<name>.tsx): empty, it
// offers that composition as a card (its picture, size, frame rate and length, and 渲染视频), as it does a JSON one,
// and 渲染当前合成 takes it; the menu's 导出合成文件（.moga） writes it as a bundle. Light and dark screenshots go to out/studio-nsh/.
// nsh test --target web test/export-tsx.test.tsx, against a running `moga serve` on a seeded project
// (scripts/studio-seed.ts), whose teaser is converted to TSX.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`export panel on a TSX composition ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 30000 });
    await app.waitFor('text:teaser', { timeout: 30000 });
    await app.press('id:rail-exports');
    await app.waitFor('id:export-offer-render', { timeout: 10000 });
    expect(app.texts().some((t) => /\d+×\d+ · \d+ fps · \d+\.\d s/.test(t))).toBe(true);
    expect(app.enabled('id:exports-render')).toBe(true);
    // its picture is drawn first, being on screen
    await app.wait(10000);
    await app.screenshot(out(`export-tsx-${colorScheme}`));

    await app.press('id:exports-more');
    await app.wait(600);
    await app.screenshot(out(`export-tsx-menu-${colorScheme}`));
    await app.press('text:导出合成文件（.moga）');
    await app.waitFor('id:export-list', { timeout: 10000 });
    await app.waitFor('text:teaser.moga', { timeout: 30000 });
    await app.wait(800);
    await app.screenshot(out(`export-tsx-file-${colorScheme}`));
  }, 120000);
}
