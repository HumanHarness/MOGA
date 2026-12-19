// The rail cloud for changes only in a browser tab, not saved to the browser (#2046), light and dark, 简体中文, from a
// set status (no server). nsh test --target web test/local-copy-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const editor = 'http://127.0.0.1:8790/p/editor/api/ops/';
// what the entry sets, answered again whenever the window asks
const status = {
  auto: false,
  signedIn: false,
  project: null,
  snapshot: null,
  last: null,
  syncing: false,
  liveSync: { state: 'off' },
  local: { state: 'unsaved', files: ['compositions/intro.tsx', 'moga.json'], elsewhere: 0 },
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`local copy rail ${colorScheme}`, async () => {
    const app = await open('./local-copy-entry.tsx', {
      locale: 'zh-CN',
      width: 1100,
      height: 520,
      colorScheme,
      storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }), 'moga.ask-analytics': 'off' },
      network: { ['POST ' + editor + 'cloud_sync_status']: { body: { ok: true, result: status } } },
    });
    await app.waitFor('id:rail-cloud', { timeout: 20000 });
    // the window's first ask answered
    await app.wait(2500);
    expect(app.shows('id:rail-cloud-word')).toBe(true);
    await app.screenshot(`../out/pr/local-copy-word-${colorScheme}.png`);
    await app.hover('id:rail-cloud');
    await app.wait(1200);
    await app.screenshot(`../out/pr/local-copy-rail-${colorScheme}.png`);
    await app.press('id:rail-cloud');
    await app.waitFor('id:cloud-panel', { timeout: 10000 });
    await app.wait(800);
    await app.screenshot(`../out/pr/local-copy-panel-${colorScheme}.png`);
  }, 60000);
