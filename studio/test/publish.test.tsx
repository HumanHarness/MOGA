// Publishing from the library, light and dark: right-click a project component, sign in (the code dialog), publish it,
// then 在线 › 我的 shows it with its imports, and the profile dialog edits the name on it. Against a running
// `moga serve --project <a copy of examples/components>` whose MOGA_HUB_URL is `pnpm hub:local --sign-in-as Vain`, which
// confirms every sign-in code by itself. nsh test --target web test/publish.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`publish ${colorScheme}`, async () => {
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
    await app.wait(400);
    await app.screenshot(out(`publish-menu-${colorScheme}`));
    await app.press('text:发布到在线素材库');

    // signed out: the sign-in dialog first, then the code to confirm in the browser
    await app.waitFor('id:sign-in-dialog', { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`publish-sign-in-${colorScheme}`));
    await app.press('id:sign-in-go');
    await app.waitFor('id:sign-in-code', { timeout: 5000 });
    expect(app.openedUrls().some((u) => u.includes('/activate'))).toBe(true);
    await app.wait(300);
    await app.screenshot(out(`publish-code-${colorScheme}`));

    // confirmed: the publish dialog, under their name
    await app.waitFor('id:publish-dialog', { timeout: 15000 });
    await app.type('id:publish-description', '一个会数数的数字卡片');
    await app.wait(400);
    await app.screenshot(out(`publish-dialog-${colorScheme}`));
    await app.press('id:publish-go');
    await app.waitUntil(() => !app.shows('id:publish-dialog'), { timeout: 30000 });

    // 在线 › 我的: what they published, with how often it was imported
    await app.press('id:scope-online');
    await app.waitFor('id:account-bar', { timeout: 10000 });
    await app.press('id:account-mine');
    await app.waitFor('id:online-stats-stat-tile', { timeout: 10000 });
    await app.wait(1200);
    await app.screenshot(out(`publish-mine-${colorScheme}`));

    await app.press('id:account-edit');
    await app.waitFor('id:profile-dialog', { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`publish-profile-${colorScheme}`));
    await app.press('id:profile-cancel');
    await app.waitUntil(() => !app.shows('id:profile-dialog'), { timeout: 5000 });
    await app.press('id:account-sign-out');
    await app.waitFor('id:account-sign-in', { timeout: 5000 });
  }, 120000);
