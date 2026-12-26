// The library as one browser: folders like After Effects' Project panel, kind chips and search across every folder.
// nsh test --target web test/browser.test.tsx, against a freshly seeded demo (node scripts/studio-seed.ts).
import { open, test } from 'nsh/test';
import { pickFilter } from './place';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });

const out = (name: string) => `../out/studio-nsh/${name}.png`;

test('file a composition in a folder, browse into it, search every folder (light)', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'light',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
  });
  await app.waitFor('id:stage', { timeout: 15000 });
  await app.wait(1000);
  await app.press('label:素材');
  await app.waitFor('id:browser', { timeout: 10000 });
  // 新建文件夹 makes it at once and opens its name to be typed over
  await app.press('id:new-folder');
  await app.waitFor('id:folder-name', { timeout: 5000 });
  await app.clear('id:folder-name');
  await app.type('id:folder-name', '片头');
  await app.keyboard.press('enter');
  await app.waitFor('id:folder-片头', { timeout: 5000 });
  // a click selects, and the selected row offers 移动到
  await app.press('id:item-composition-teaser');
  await app.press('id:move-composition-teaser');
  await app.press('text:片头 >> nth=1');
  await app.waitFor('label:打开文件夹 片头', { timeout: 5000 });
  await app.wait(600);
  await app.screenshot(out('browser-light'));
  await app.press('id:folder-片头');
  await app.wait(500);
  await app.screenshot(out('dbg-after-folder'));
  await app.waitFor('id:item-composition-teaser', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('browser-folder-light'));
  // search looks below every folder, and says where each hit is filed
  await app.press('label:回到项目顶层');
  await app.type('id:browse-search', 'teaser');
  await app.waitFor('id:item-composition-teaser', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('browser-search-light'));
}, 60000);

test('kind chips narrow the browser (dark)', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    colorScheme: 'dark',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
  });
  await app.waitFor('id:stage', { timeout: 15000 });
  await app.wait(1000);
  await app.press('label:素材');
  await app.waitFor('id:browser', { timeout: 10000 });
  await app.wait(600);
  await app.screenshot(out('browser-dark'));
  await pickFilter(app, 'kind-asset');
  await app.waitFor('id:item-media-media/aurora.webp', { timeout: 5000 });
  await app.wait(400);
  await app.screenshot(out('browser-assets-dark'));
}, 60000);
