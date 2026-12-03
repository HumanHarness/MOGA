// The library's control bar and 导出, light and dark: the cloud sync status (存到云端, the turning ring while the first
// save runs, 已同步), the 工程 menu, and 导出 appearing only once a composition is picked.
// Against `moga serve --project <a copy of examples/tobs with a large file in it, never saved to the cloud>` whose MOGA_HUB_URL is a local Hub
// (scripts/hub-local.ts --sign-in-as <name>), signed in (hub-sign-in --wait). One scheme per fresh copy:
// nsh test --target web test/library-controls-shots.test.tsx --filter light
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`library controls ${colorScheme}`, async () => {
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
    await app.waitFor('id:cloud-status', { timeout: 15000 });
    await app.wait(800);
    expect(app.shows('id:library-export')).toBe(false);
    await app.screenshot(out(`library-controls-${colorScheme}`));
    // the first save sends the whole project: the ring turns until it is in the cloud
    await app.press('id:cloud-status');
    await app.waitFor('id:cloud-syncing', { timeout: 5000 });
    await app.screenshot(out(`library-syncing-${colorScheme}`));
    await app.waitFor('id:cloud-status >> text:已同步', { timeout: 60000 });
    await app.wait(300);
    await app.screenshot(out(`library-synced-${colorScheme}`));
    await app.press('id:project-menu');
    await app.wait(400);
    await app.screenshot(out(`project-menu-${colorScheme}`));
    await app.keyboard.press('escape');
    // 导出 comes with what is picked, and says how many (library-export.test.tsx picks two)
    await app.press('id:item-composition-teaser');
    await app.waitFor('id:library-export >> text:导出 1 项', { timeout: 5000 });
    await app.press('id:library-export');
    await app.wait(400);
    await app.screenshot(out(`library-export-picked-${colorScheme}`));
  }, 120000);
