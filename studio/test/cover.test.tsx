// Choosing a package's cover, light and dark: paste a picture into the publish dialog's cover area, publish, and the
// card in 在线 shows it; then in Settings › 账号 drop another picture on the cover area to replace it, and go back to
// the automatic cover. Against a running `moga serve --project <a copy of examples/components>` whose MOGA_HUB_URL is
// `pnpm hub:local --sign-in-as Vain`. nsh test --target web test/cover.test.tsx
import { open, test } from 'nsh/test';
import { pickFilter } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;
const file = (name: string) => new URL(`./fixtures/${name}`, import.meta.url).href.replace(/^asset:/, 'file://').replace(/^file:\/\//, '');

for (const colorScheme of ['light', 'dark'] as const)
  test(`cover ${colorScheme}`, async () => {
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
    await app.rightClick('id:item-component-stat-tile');
    await app.press('text:发布到在线素材库');
    await app.waitFor('id:sign-in-dialog', { timeout: 5000 });
    await app.press('id:sign-in-go');
    await app.waitFor('id:publish-dialog', { timeout: 15000 });

    // pasted: a screenshot or a picture copied from anywhere
    await app.paste('id:publish-cover-paste-field', { files: [file('banner-blue.png')] });
    await app.wait(600);
    await app.screenshot(out(`cover-publish-${colorScheme}`));
    await app.press('id:publish-go');
    await app.waitUntil(() => !app.shows('id:publish-dialog'), { timeout: 60000 });

    await pickFilter(app, 'scope-online');
    await app.waitFor('id:online-stat-tile', { timeout: 10000 });
    await app.wait(1500);
    await app.screenshot(out(`cover-online-${colorScheme}`));

    // Settings › 账号: paste another picture over it (dropping one is cover-drop.test.tsx, headless)
    await app.press('id:account-manage');
    await app.waitFor('id:my-cover-stat-tile', { timeout: 10000 });
    await app.press('id:my-cover-stat-tile');
    await app.waitFor('id:cover-dialog', { timeout: 5000 });
    await app.paste('id:cover-paste-field', { files: [file('banner-orange.png')] });
    await app.wait(600);
    await app.screenshot(out(`cover-change-${colorScheme}`));
    await app.press('id:cover-save');
    await app.waitUntil(() => !app.shows('id:cover-dialog'), { timeout: 10000 });

    // and back to the automatic one
    await app.press('id:my-cover-stat-tile');
    await app.waitFor('id:cover-reset', { timeout: 5000 });
    await app.press('id:cover-reset');
    await app.waitUntil(() => !app.shows('id:cover-dialog'), { timeout: 10000 });
    await app.press('id:account-page-sign-out');
    await app.waitFor('id:account-page-sign-in', { timeout: 5000 });
  }, 150000);
