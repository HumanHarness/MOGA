// Tags in the library, light and dark: rows with their tags, the tag editor of a picked row, the filter menu's 标签
// section with one on, and the publish dialog's tags. Against a running `moga serve --project <a copy of
// examples/components with some tags>` whose MOGA_HUB_URL is `pnpm hub:local --sign-in-as Vain`. Steps the Studio
// before tags does not have are skipped, so the same file takes the Before pictures.
// nsh test --target web test/tags-shots.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`tags ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.press('id:rail-library');
    await app.waitFor('id:item-component-stat-tile', { timeout: 15000 });
    await app.press('id:item-component-stat-tile');
    await app.wait(600);
    await app.screenshot(out(`tags-rows-${colorScheme}`));
    if (app.shows('id:tags-component-stat-tile')) {
      await app.press('id:tags-component-stat-tile');
      await app.waitFor('id:tags-editor-component-stat-tile', { timeout: 5000 });
      await app.type('id:tags-field-component-stat-tile', 'kpi');
      await app.wait(400);
      await app.screenshot(out(`tags-editor-${colorScheme}`));
      await app.press('id:tags-component-stat-tile');
      await app.wait(300);
    }

    await app.press('id:library-filter');
    await app.waitFor('id:library-filters', { timeout: 5000 });
    if (app.shows('id:tag-data')) await app.press('id:tag-data');
    await app.wait(800);
    await app.screenshot(out(`tags-filter-${colorScheme}`));
    await app.press('id:library-filter');
    await app.wait(800);
    await app.screenshot(out(`tags-filtered-${colorScheme}`));

    await app.rightClick('id:item-component-stat-tile');
    await app.wait(400);
    await app.press('text:发布到在线素材库');
    if (app.shows('id:sign-in-dialog')) await app.press('id:sign-in-go');
    await app.waitFor('id:publish-dialog', { timeout: 15000 });
    await app.wait(1000);
    await app.screenshot(out(`tags-publish-${colorScheme}`));
    await app.press('text:取消');
  }, 150000);
