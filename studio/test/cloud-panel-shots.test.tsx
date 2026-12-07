// The rail's cloud and its panel, light and dark: a project never saved to the cloud (未同步, and the panel that turns
// cloud sync on), 同步中 while the first upload runs, then the cloud project's panel (its room's state, the space,
// 删除云端工程 and what it asks first).
// Against `moga serve --project <a copy of examples/tobs with a large file in it, never saved to the cloud>` whose
// MOGA_HUB_URL is a local Hub (scripts/hub-local.ts --sign-in-as <name>), signed in. One scheme per fresh copy:
// nsh test --target web test/cloud-panel-shots.test.tsx --filter light
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`cloud panel ${colorScheme}`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:stage', { timeout: 20000 });
    // above Search: not in the cloud yet
    await app.waitFor('id:rail-cloud >> text:未同步', { timeout: 20000 });
    await app.wait(500);
    await app.screenshot(out(`cloud-rail-off-${colorScheme}`));
    await app.press('id:rail-cloud');
    await app.waitFor('id:cloud-turn-on', { timeout: 5000 });
    await app.wait(800);
    await app.screenshot(out(`cloud-panel-off-${colorScheme}`));
    // the first upload sends the whole project
    await app.press('id:cloud-turn-on');
    await app.waitFor('id:rail-cloud >> text:同步中', { timeout: 5000 });
    await app.screenshot(out(`cloud-panel-turning-on-${colorScheme}`));
    await app.waitFor('id:cloud-delete', { timeout: 90000 });
    await app.waitFor('id:cloud-space', { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(out(`cloud-panel-live-${colorScheme}`));
    // deleting asks first, and says what goes and what stays
    await app.press('id:cloud-delete');
    await app.waitFor('id:ask-first', { timeout: 5000 });
    await app.wait(400);
    await app.screenshot(out(`cloud-panel-delete-${colorScheme}`));
    expect(app.shows('text:从云端删除')).toBe(true);
  }, 180000);
