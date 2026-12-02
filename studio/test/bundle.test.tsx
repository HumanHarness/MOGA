// Publishing a library folder as a bundle, light and dark: right-click the folder, sign in, see what the bundle holds
// and leaves out, publish it; then 在线 shows its card with what it holds, and Settings › 账号 lists it. Against a running
// `moga serve --project <a copy of examples/components with a folder 动效套件 of components, a skill and rules>` whose
// MOGA_HUB_URL is `pnpm hub:local --sign-in-as Vain`. nsh test --target web test/bundle.test.tsx
import { open, test } from 'nsh/test';
import { pickFilter } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`bundle ${colorScheme}`, async () => {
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
    await app.waitFor('id:folder-动效套件', { timeout: 15000 });
    await app.rightClick('id:folder-动效套件');
    await app.wait(400);
    await app.screenshot(out(`bundle-menu-${colorScheme}`));
    await app.press('text:把文件夹发布到在线素材库');

    await app.waitFor('id:sign-in-dialog', { timeout: 5000 });
    await app.press('id:sign-in-go');
    await app.waitFor('id:publish-dialog', { timeout: 15000 });
    await app.waitFor('id:publish-skipped', { timeout: 5000 });
    await app.type('id:publish-name', 'motion-kit');
    await app.type('id:publish-description', '数字卡片、列表和教 agent 用它们的技能');
    await app.wait(400);
    await app.screenshot(out(`bundle-dialog-${colorScheme}`));
    await app.press('id:publish-go');
    await app.waitUntil(() => !app.shows('id:publish-dialog'), { timeout: 60000 });

    await pickFilter(app, 'scope-online');
    await app.waitFor('id:online-contents-motion-kit', { timeout: 10000 });
    await app.wait(1200);
    await app.screenshot(out(`bundle-online-${colorScheme}`));

    await app.press('id:account-manage');
    await app.waitFor('id:my-package-motion-kit', { timeout: 10000 });
    await app.wait(600);
    await app.screenshot(out(`bundle-settings-${colorScheme}`));
    await app.press('id:account-page-sign-out');
    await app.waitFor('id:account-page-sign-in', { timeout: 5000 });
  }, 150000);
