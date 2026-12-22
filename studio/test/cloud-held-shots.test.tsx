// The rail cloud's line for files held on this copy (#2046), light and dark, 简体中文, from a set status (no server).
// nsh test --target web test/cloud-held-shots.test.tsx
import { expect, open, test } from 'nsh/test';

const editor = 'http://127.0.0.1:8790/p/editor/api/ops/';
// what the entry sets, answered again whenever the window asks
const status = {
  auto: true,
  signedIn: true,
  project: 'pj-held',
  snapshot: null,
  last: null,
  syncing: false,
  liveSync: {
    room: 'pj-held',
    state: 'live',
    rev: 42,
    held: ['compositions/intro.tsx', 'assets/card.json', 'TASTE.md'],
    heldWhy: { 'compositions/intro.tsx': 'parse', 'assets/card.json': 'parse', 'TASTE.md': 'empty' },
  },
};

for (const colorScheme of ['light', 'dark'] as const)
  test(`cloud held line ${colorScheme}`, async () => {
    const app = await open('./cloud-held-entry.tsx', {
      locale: 'zh-CN',
      width: 1100,
      height: 240,
      colorScheme,
      network: { ['POST ' + editor + 'cloud_sync_status']: { body: { ok: true, result: status } } },
    });
    await app.waitFor('id:rail-cloud', { timeout: 20000 });
    // the window's first ask answered
    await app.wait(2500);
    await app.screenshot(`../out/pr/cloud-held-rail-${colorScheme}.png`);
    await app.hover('id:rail-cloud');
    await app.wait(1200);
    await app.screenshot(`../out/pr/cloud-held-${colorScheme}.png`);
    expect(app.shows('id:rail-cloud')).toBe(true);
  }, 60000);
