// The rail's cloud panel on Free with its 3 cloud projects kept (hub/plans.ts projectsOf), light and dark: in place of
// 开启云端同步, why not and the way to more (升级, 管理云端工程), with the count beside the space used; and Settings ›
// 套餐 saying what Free keeps.
// Against `moga serve --project <a project never saved to the cloud>` whose MOGA_HUB_URL is
// `node scripts/hub-local.ts --sign-in-as <name>`, signed in (hub_sign_in), with the person set to Free
// (PUT /v1/admin/plans/user_local { plan: 'free', trial: null }) and 3 cloud projects made (POST /v1/projects).
// nsh test --target web test/cloud-limit-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`cloud project limit ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.waitFor('id:rail-cloud >> text:未同步', { timeout: 20000 });
    await app.press('id:rail-cloud');
    await app.waitFor('id:cloud-limit-upgrade', { timeout: 10000 });
    await app.waitFor('id:cloud-space-projects', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`cloud-limit-panel-${colorScheme}`));
    expect(app.shows('text:免费版最多 3 个云端工程')).toBe(true);
    expect(app.shows('id:cloud-turn-on')).toBe(false);
  }, 120000);
