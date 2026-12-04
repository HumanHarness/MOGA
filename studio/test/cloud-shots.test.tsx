// Whole projects on MOGA Hub, light and dark: the start screen with the person's cloud projects and the Marketplace's
// projects to explore, then the library's 工程 menu and the dialog that publishes this project to the Marketplace as a
// project package. Against a running
// `moga serve --project <a project saved to the cloud>` whose MOGA_HUB_URL is
// `node scripts/hub-local.ts --sign-in-as Vain --projects`, signed in (hub_sign_in), MOGA_HUB_TOKEN unset.
// nsh test --target web test/cloud-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`cloud projects ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.onboarded': '1', 'moga.setup': 'done', 'moga.seen-version': '9.9.9' },
    });
    await app.waitFor('id:launcher', { timeout: 20000 });
    await app.waitFor('id:launch-explore', { timeout: 20000 });
    await app.waitFor('id:launch-cloud', { timeout: 20000 });
    await app.wait(2500);
    await app.scroll('id:launcher-scroll', 2000);
    await app.wait(1500);
    await app.screenshot(out(`cloud-launcher-${colorScheme}`));
  }, 90000);

for (const colorScheme of ['light', 'dark'] as const)
  test(`publish a project ${colorScheme}`, async () => {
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
    await app.waitFor('id:project-menu', { timeout: 15000 });
    await app.press('id:project-menu');
    await app.wait(500);
    await app.screenshot(out(`cloud-project-menu-${colorScheme}`));
    await app.press('text:发布到素材市场（工程包）…');
    await app.waitFor('id:publish-dialog', { timeout: 10000 });
    await app.waitFor('id:publish-project', { timeout: 5000 });
    await app.type('id:publish-description', '新品发布短片：开场的数字卡片和列表依次出现，可以看看节奏是怎么排的。');
    await app.wait(500);
    await app.screenshot(out(`cloud-publish-${colorScheme}`));
    expect(app.shows('id:publish-go')).toBe(true);
  }, 90000);
