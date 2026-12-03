// The library's 导出 (features/library-export.tsx): not there until something is picked; one composition, then a
// second with Shift, each time saying how many and offering video for the compositions.
// nsh test test/library-export.test.tsx (headless), against `moga serve --project examples/tobs`.
import { expect, open, test } from 'nsh/test';

const ZH = JSON.stringify({ ui: 'zh-CN' });

test('导出 comes with what is picked', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    network: 'live',
    storage: { 'moga.ask-analytics': 'off', 'moga.settings': ZH, 'moga.launcher': 'off', 'moga.library-view': 'list' },
  });
  await app.waitFor('id:stage', { timeout: 20000 });
  await app.press('id:rail-library');
  await app.waitFor('id:item-composition-teaser', { timeout: 15000 });
  expect(app.shows('id:library-export')).toBe(false);
  await app.press('id:item-composition-teaser');
  await app.waitFor('id:library-export >> text:导出 1 项', { timeout: 5000 });
  await app.keyboard.down('shift');
  await app.press('id:item-composition-teaser-slash');
  await app.keyboard.up('shift');
  await app.waitFor('id:library-export >> text:导出 2 项', { timeout: 5000 });
  await app.press('id:library-export');
  await app.waitFor('text:把 2 个合成导出为视频…', { timeout: 5000 });
  expect(app.shows('text:把 2 项各存成一个文件，可导入别的工程')).toBe(true);
  await app.keyboard.press('escape');
  // a press elsewhere picks only that: the count follows
  await app.press('id:item-composition-teaser');
  await app.waitFor('id:library-export >> text:导出 1 项', { timeout: 5000 });
}, 60000);
