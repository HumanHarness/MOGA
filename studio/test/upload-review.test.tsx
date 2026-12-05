// Upload review in the Studio, light and dark (features/publish.tsx, features/account.tsx; hub/review.ts): the publish
// dialog asks who sees it (Private: only you can see it, or Request publication), the toast says where it went, and
// Settings › 账号 shows the package waiting for review. Against a running `moga serve --project <a copy of
// examples/components>` whose MOGA_HUB_URL is `pnpm hub:local --sign-in-as Vain`. nsh test --target web test/upload-review.test.tsx
import { open, test } from 'nsh/test';
import { pickFilter } from './place';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`upload review ${colorScheme}`, async () => {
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
    await app.press('text:发布到素材市场…');
    await app.waitFor('id:sign-in-dialog', { timeout: 5000 });
    await app.press('id:sign-in-go');
    await app.waitFor('id:publish-dialog', { timeout: 15000 });
    await app.scroll('id:publish-body', 4000);
    await app.wait(300);
    // who sees it: private by default; ask for it to be listed
    if (app.shows('id:publish-visibility-request')) await app.press('id:publish-visibility-request');
    await app.wait(400);
    await app.screenshot(out(`upload-review-dialog-${colorScheme}`));
    await app.press('id:publish-go');
    await app.waitUntil(() => !app.shows('id:publish-dialog'), { timeout: 90000 });
    await app.wait(300);
    await app.screenshot(out(`upload-review-sent-${colorScheme}`));

    // Settings › 账号: the package and where it stands
    await pickFilter(app, 'scope-online');
    await app.press('id:account-manage');
    await app.waitFor('id:my-package-stat-tile', { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`upload-review-mine-${colorScheme}`));
    await app.press('id:account-page-sign-out');
    await app.waitFor('id:account-page-sign-in', { timeout: 5000 });
  }, 180000);
