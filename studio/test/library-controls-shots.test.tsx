// The library's control bar and 导出, light and dark: the 工程 menu, and 导出 appearing only once a composition is
// picked (the project's cloud sync is the rail's: cloud-panel-shots.test.tsx).
// Against `moga serve --project <a copy of examples/tobs>`:
// nsh test --target web test/library-controls-shots.test.tsx
import { expect, test } from 'nsh/test';
import { open, THEMES } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of THEMES)
  test(`library controls ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      storage: { 'moga.settings': ZH, 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:project-menu', { timeout: 15000 });
    await app.wait(800);
    expect(app.shows('id:library-export')).toBe(false);
    await app.screenshot(out(`library-controls-${colorScheme}`));
    await app.press('id:project-menu');
    await app.wait(400);
    await app.screenshot(out(`project-menu-${colorScheme}`));
    await app.keyboard.press('escape');
    // 导出 comes with what is picked, and says how many (library-export.test.tsx picks two)
    await app.press('id:item-composition-teaser');
    await app.waitFor('id:library-export >> text:导出 1 项', { timeout: 5000 });
    await app.press('id:library-export');
    await app.wait(400);
    await app.screenshot(out(`library-export-picked-${colorScheme}`));
  }, 120000);
