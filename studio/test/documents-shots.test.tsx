// Before / after pictures of documents (a PDF, a Word file) in the library and @ in the composer.
// nsh test --target web test/documents-shots.test.tsx, against the seeded demo with a PDF and a Word file imported.
import { open, test } from 'nsh/test';
import { pickFilter } from './place';

// the Studio in Chinese: on the web target the browser's language would win
const ZH = JSON.stringify({ ui: 'zh-CN' });
const out = (name: string) => `../out/studio-nsh/documents/${name}.png`;

for (const colorScheme of ['light', 'dark'] as const)
  test(`documents (${colorScheme})`, async () => {
    const app = await open('../App.tsx', {
      locale: 'zh-CN',
      width: 1440,
      height: 900,
      colorScheme,
      network: 'live',
      storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off' },
    });
    await app.waitFor('id:composer', { timeout: 20000 });
    await app.wait(1500);
    // @ a document by a word of its title
    await app.type('id:composer', '@白皮书');
    await app.wait(2000);
    await app.screenshot(out(`mention-${colorScheme}`));
    if (app.shows('id:suggestions')) {
      // taken: it waits in the composer as a reference
      await app.keyboard.press('enter');
      await app.type('id:composer', '基于这个文档做一个 30 秒的说明视频');
      await app.wait(800);
      await app.screenshot(out(`picked-${colorScheme}`));
    }
    await app.clear('id:composer');
    // the library, 素材, found by a word of its title
    await app.press('id:rail-library');
    await app.waitFor('id:browser', { timeout: 10000 });
    await pickFilter(app, 'kind-asset');
    await app.type('id:browse-search', '说明');
    await app.wait(1500);
    await app.screenshot(out(`library-${colorScheme}`));
  }, 90000);
