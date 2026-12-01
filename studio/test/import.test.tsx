// The library's + brings files in, each as what it is: a picture under 素材 · 图片, a skill under 技能.
// Picking files needs the headless host: nsh test test/import.test.tsx (no --target), against a freshly seeded demo.
import { expect, open, test } from 'nsh/test';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const enc = (s: string) => new TextEncoder().encode(s);

test('import a picture and a skill from the library', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: { 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:rail-library', { timeout: 20000 });
  await app.press('id:rail-library');
  await app.waitFor('id:browser');
  app.onPick(() => [
    { name: 'poster.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
    { name: 'calm.md', data: enc('---\nname: calm\ndescription: Make every motion calmer\n---\nHalve the speeds.\n') },
  ]);
  await app.press('id:import');
  // the imports card lists both files and says when they are in
  await app.waitFor('id:imports-title >> text:已导入 2 个文件', { timeout: 10000 });
  expect(app.shows('id:import-job-poster.png')).toBe(true);
  expect(app.shows('id:import-job-calm.md')).toBe(true);
  expect(app.picks()[0]!.multiple).toBe(true);
  await app.waitFor('text:poster.png', { timeout: 5000 });
  await app.waitFor('text:/calm', { timeout: 5000 });
  // under 素材, the pictures
  await app.press('id:kind-asset');
  await app.press('id:media-image');
  await app.waitFor('text:poster.png');
  expect(app.shows('id:browser >> text:botCard')).toBe(false);
}, 60000);

test('a large file shows its bytes going in, on the card and in the library', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    network: 'live',
    storage: { 'moga.settings': ZH, 'moga.launcher': 'off' },
  });
  await app.waitFor('id:rail-library', { timeout: 20000 });
  await app.press('id:rail-library');
  await app.waitFor('id:browser');
  // 12 MB: sent in three parts, so the card shows a share of it before it is in
  const big = new Uint8Array(12 * 1024 * 1024);
  app.onPick(() => [{ name: 'long-take.mp4', data: big }]);
  await app.press('id:import');
  await app.waitFor('id:imports', { timeout: 5000 });
  await app.waitFor('id:importing-long-take.mp4', { timeout: 5000 });
  await app.waitFor('id:imports-title >> text:已导入 1 个文件', { timeout: 30000 });
  await app.waitFor('id:browser >> text:long-take.mp4', { timeout: 5000 });
  expect(app.shows('id:importing-long-take.mp4')).toBe(false);
}, 60000);
