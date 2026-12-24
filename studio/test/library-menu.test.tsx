// The library's cards and rows say what a press does: a card opens in its tab with its own button (not only a double
// click), and a right click (a held finger on a touch screen, the same ContextMenu) opens a menu on any card or row: open, quote in the chat, export, and for
// what is picked together, the same for all of them. nsh test --target web test/library-menu.test.tsx, against a
// running `moga serve` with the seeded project (node scripts/studio-seed.ts).
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of THEMES)
  test(`the library's open button and menu (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      width: 1440,
      height: 900,
      colorScheme,
      locale: 'zh-CN',
      storage: { 'moga.settings': ZH },
    });
    await app.waitFor('id:rail-library', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:card-composition-teaser', { timeout: 10000 });
    await app.wait(3000);
    await app.screenshot(out(`library-menu-grid-${colorScheme}`));

    // a right click on a card: open, quote, export
    await app.rightClick('id:card-open-composition-teaser');
    await app.waitUntil(() => app.menu() !== null, { timeout: 5000 });
    const labels = JSON.stringify(app.menu());
    for (const label of ['打开', '在对话里引用', '把这个合成导出为视频…', '存成一个文件，可导入别的工程']) expect(labels).toContain(label);
    await app.chooseMenuItem('打开');
    await app.waitFor('id:tab-tsx-compositions/teaser.tsx', { timeout: 5000 });

    // rows have the same menu
    await app.press('id:library-view-list');
    // the rows come in a few at a time, and one hears a right click once all are there: the last is a picture
    await app.waitFor('text:coffee.webp', { timeout: 10000 });
    await app.choose('id:item-composition-badge', '打开');
    await app.waitFor('id:tab-tsx-compositions/badge.tsx', { timeout: 5000 });
  }, 90000);
