// Cloud renders, light and dark: the Home's 云端成品 with videos a person and an agent sent to the cloud (who sent each,
// its size and when, download, a share link whose time is picked, and delete), then an export in the Exports panel asked to go to the cloud while it renders, once
// it is there (已在云端).
// nsh test --target web test/cloud-renders-shots.test.tsx, against a running `moga serve` signed in to
// `node scripts/hub-local.ts --sign-in-as Vain`, with a project whose composition showcase renders, and a few cloud
// renders sent first (`moga cloud_render out/<file>`, and one over HTTP: the person's).
import { open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const) {
  test(`home cloud renders ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: {
        'moga.ask-analytics': 'off',
        'moga.settings': ZH,
        'moga.onboarded': '1',
        'moga.setup': 'done',
        'moga.seen-version': '9.9.9',
      },
    });
    await app.waitFor('id:launcher', { timeout: 20000 });
    await app.press('id:home-nav-renders');
    await app.waitFor('id:home-renders-list', { timeout: 10000 });
    await app.wait(1500);
    await app.screenshot(out(`cloud-renders-home-${colorScheme}`));
    // 分享链接 on the newest: how long the link works is picked as it is made
    await app.press('label:分享链接 >> nth=0');
    await app.wait(600);
    await app.screenshot(out(`cloud-renders-share-${colorScheme}`));
    await app.press('text:7 天有效');
    await app.wait(1500);
    await app.screenshot(out(`cloud-renders-shared-${colorScheme}`));
  }, 90000);

  test(`export to the cloud ${colorScheme}`, async () => {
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
      },
    });
    await app.waitFor('id:stage', { timeout: 15000 });
    await app.press('id:rail-exports');
    await app.waitFor('id:export-offer-render-now', { timeout: 10000 });
    await app.press('id:export-offer-render-now');
    await app.waitFor('id:export-list', { timeout: 10000 });
    await app.waitFor('id:export-cloud-1', { timeout: 10000 });
    await app.press('id:export-cloud-1');
    await app.waitFor('text:已在云端', { timeout: 120000 });
    await app.wait(600);
    await app.screenshot(out(`cloud-renders-export-done-${colorScheme}`));
  }, 180000);
}
