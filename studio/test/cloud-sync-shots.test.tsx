// Auto sync in Settings › 账号, light and dark, with a conflict: this project changed here and on another computer.
// Against `moga serve --project <a project saved to the cloud>` whose MOGA_HUB_URL is a local Hub (scripts/hub-local.ts),
// signed in, auto sync on (set_cloud_sync true), and a save from another computer since (cloud_sync answers conflict).
// nsh test --target web test/cloud-sync-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

for (const colorScheme of ['light', 'dark'] as const)
  test(`cloud sync ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    await app.wait(1500);
    await app.screenshot(`../out/studio-nsh/cloud-sync-notice-${colorScheme}.png`);
    await app.press('id:rail-settings');
    await app.waitFor('id:settings-screen');
    await app.press('id:settings-nav-account');
    await app.waitFor('id:cloud-sync-theirs', { timeout: 10000 });
    await app.wait(500);
    await app.screenshot(`../out/studio-nsh/cloud-sync-settings-${colorScheme}.png`);
    expect(app.shows('id:cloud-sync-mine')).toBe(true);
  }, 90000);
