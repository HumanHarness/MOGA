// The library's cards and rows say what a press does: a card opens in its tab with its own button (not only a double
// click), and a right click (a held finger on a touch screen, the same ContextMenu) opens a menu on any card or row: open, quote in the chat, export, and for
// what is picked together, the same for all of them. nsh test --target web test/library-menu.test.tsx, against a
// running `moga serve` with the seeded project (node scripts/studio-seed.ts).
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`the library's open button and menu (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      locale: 'zh-CN',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:rail-library', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:card-asset-botCard', { timeout: 10000 });
    await app.wait(3000);
    await app.screenshot(out(`library-menu-grid-${colorScheme}`));

    // a shape or a text is seen in its compositions, never opened alone: its card has no open button
    expect(app.shows('id:open-asset-botCard')).toBe(false);

    // a right click on a card: open, quote, export
    await app.rightClick('id:card-open-composition-teaser');
    await app.wait(400);
    for (const label of ['打开', '在对话里引用', '把这个合成导出为视频…', '存成一个文件，可导入别的工程']) expect(app.shows(`text:${label}`)).toBe(true);
    await app.screenshot(out(`library-menu-card-${colorScheme}`));
    await app.press('text:打开');
    await app.waitFor('id:tab-composition-teaser', { timeout: 5000 });

    // rows have the same menu: a text's, with no 打开
    await app.press('id:library-view-list');
    await app.waitFor('id:row-asset-title', { timeout: 5000 });
    await app.rightClick('id:item-asset-title');
    await app.wait(400);
    expect(app.shows('text:在对话里引用')).toBe(true);
    expect(app.shows('text:打开')).toBe(false);
    await app.screenshot(out(`library-menu-row-${colorScheme}`));
    await app.keyboard.press('escape');
    await app.press('id:library-view-grid');
  }, 90000);
