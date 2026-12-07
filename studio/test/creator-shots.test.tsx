// Marketplace creators in the Studio, light and dark (features/account.tsx, features/publish.tsx; hub/creators.ts):
// someone who is not a creator publishes privately, with no 申请公开 in the publish dialog, then becomes one in
// Settings › 账号 with an invite code, after which 申请公开 shows on their packages. Against a running
// `moga serve --project <a copy of examples/components>` whose MOGA_HUB_URL is `pnpm hub:local --sign-in-as Vain`, and
// whose MOGA_BETA_URL (the Hub's too) is a copy of trymoga.app's invite codes. nsh test --target web test/creator-shots.test.tsx
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`creator ${colorScheme}`, async () => {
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
    await app.press('text:上传到云端…');
    await app.waitFor('id:sign-in-dialog', { timeout: 5000 });
    await app.press('id:sign-in-go');
    await app.waitFor('id:publish-dialog', { timeout: 15000 });
    await app.scroll('id:publish-body', 4000);
    await app.waitFor('id:publish-visibility-creator', { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`creator-publish-${colorScheme}`));
    await app.press('id:publish-go');
    await app.waitUntil(() => !app.shows('id:publish-dialog'), { timeout: 90000 });

    // Settings › 账号: not a creator yet, so no 申请公开 on the package; an invite code makes them one
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-screen');
    await app.press('id:settings-nav-account');
    await app.waitFor('id:creator-redeem', { timeout: 10000 });
    await app.waitFor('id:my-package-stat-tile', { timeout: 10000 });
    await app.scroll('id:creator-redeem', 0);
    await app.type('id:creator-code', 'MOGA-7K2P-QX9D');
    await app.wait(600);
    await app.screenshot(out(`creator-redeem-${colorScheme}`));
    await app.press('id:creator-submit');
    await app.waitFor('id:creator-yes', { timeout: 10000 });
    await app.waitFor('id:my-request-stat-tile', { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`creator-yes-${colorScheme}`));
  }, 180000);
