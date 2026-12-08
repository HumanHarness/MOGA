// More ways to export, light and dark: the library's right-click menu exports a composition, the dialog exports every
// composition open in a tab, and the Exports panel lists each video in one line, with its settings under it when opened.
// nsh test --target web test/export-more.test.tsx, against a running `moga serve` with two compositions (teaser and
// teaser-slash).
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`export more ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.launcher': 'off',
        'moga.library-view': 'list',
      },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.waitFor('id:export-video', { timeout: 15000 });

    // the library: right-click a composition, render it as video…
    await app.press('id:rail-library');
    await app.waitFor('id:item-composition-teaser-slash', { timeout: 10000 });
    await app.rightClick('id:item-composition-teaser-slash');
    await app.wait(400);
    await app.screenshot(out(`export-library-menu-${colorScheme}`));
    await app.press('text:把这个合成导出为视频…');
    await app.waitFor('id:export-dialog', { timeout: 5000 });
    await app.wait(600);
    await app.screenshot(out(`export-library-dialog-${colorScheme}`));
    await app.press('id:export-dialog-cancel');

    // open it in a tab too, then the preview's Export offers every open tab
    await app.press('id:open-composition-teaser-slash');
    await app.wait(1500);
    await app.press('id:export-video');
    await app.waitFor('id:export-dialog', { timeout: 5000 });
    await app.press('id:segment-tabs');
    await app.wait(800);
    await app.screenshot(out(`export-tabs-dialog-${colorScheme}`));
    await app.press('id:export-start');

    await app.waitFor('id:export-progress', { timeout: 10000 });
    await app.wait(2500);
    await app.screenshot(out(`export-list-running-${colorScheme}`));
    await app.waitFor('id:export-show-1', { timeout: 180000 });
    await app.waitFor('id:export-show-2', { timeout: 180000 });
    await app.wait(600);
    await app.screenshot(out(`export-list-done-${colorScheme}`));

    // a row's settings open under it
    await app.press('id:export-details-2');
    await app.waitFor('id:export-detail-2', { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`export-list-details-${colorScheme}`));
  }, 240000);
}
