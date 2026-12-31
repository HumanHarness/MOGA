// The library's + brings files in, each as what it is: a picture under 素材 · 图片, a skill under 技能.
// Picking files needs the headless host: nsh test test/import.test.tsx (no --target), against a freshly seeded demo.
import { expect, test } from 'nsh/test';
import { open } from './studio';
import { pickFilter } from './place';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const enc = (s: string) => new TextEncoder().encode(s);

test('import a picture and a skill from the library', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    storage: { 'moga.settings': ZH },
  });
  await app.waitFor('id:rail-library', { timeout: 20000 });
  await app.press('id:rail-library');
  await app.waitFor('id:browser');
  await app.settled();
  app.onPick(() => [
    { name: 'poster.png', data: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
    { name: 'calm.md', data: enc('---\nname: calm\ndescription: Make every motion calmer\n---\nHalve the speeds.\n') },
  ]);
  await app.press('id:import');
  expect(app.picks()[0]!.multiple).toBe(true);
  await app.waitFor('text:poster.png', { timeout: 5000 });
  await app.waitFor('text:/calm', { timeout: 5000 });
  // under 素材, the pictures
  await pickFilter(app, 'kind-asset');
  await pickFilter(app, 'media-image');
  await app.waitFor('text:poster.png');
  expect(app.shows('id:browser >> text:botCard')).toBe(false);
}, 60000);

/** A folder of footage: two videos, with pictures and music. */
const SHOOT = new URL('../../examples/sample/media', import.meta.url).href.replace(/^asset:/, 'file://');

test('a folder of footage dropped on the library comes in as a folder of what is in it', async () => {
  const app = await open('../App.tsx', { locale: 'zh-CN', width: 1440, height: 900, storage: { 'moga.settings': ZH } });
  await app.waitFor('id:rail-library', { timeout: 20000 });
  await app.press('id:rail-library');
  await app.waitFor('id:browser');
  await app.settled();
  await app.dropFiles('id:library-drop', [SHOOT]);
  const folder = 'id:folder-media';
  await app.waitFor(folder, { timeout: 30000 });
  await app.press(folder);
  await app.waitFor('id:folder-up', { timeout: 5000 });
  await app.waitFor('text:studio-take', { timeout: 5000 });
  await app.waitFor('text:coffee.webp', { timeout: 5000 });
}, 60000);
