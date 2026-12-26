// The library's menu on what is picked (features/assets-actions.ts menuOf): one row offers open, quote and export;
// two picked and right-clicked on one of them, the same for both; a row outside what is picked, that row alone.
// nsh test test/library-menu-picked.test.tsx (headless: the desktop's own menu, and ⌘/Ctrl held to pick two), against
// `moga serve --project examples/tobs`.
import { expect, test } from 'nsh/test';
import { open } from './studio';

const ZH = JSON.stringify({ ui: 'zh-CN' });

test('the menu acts on everything picked', async () => {
  const app = await open('../App.tsx', {
    locale: 'zh-CN',
    storage: { 'moga.settings': ZH, 'moga.library-view': 'list' },
  });
  await app.waitFor('id:stage', { timeout: 20000 });
  await app.press('id:rail-library');
  await app.waitFor('id:item-composition-teaser', { timeout: 15000 });
  const labels = () => (app.menu() ?? []).map((m) => m.label);
  // one row: quote, export (a component is seen in the compositions that use it, never opened on its own)
  await app.rightClick('id:item-component-m3e-button');
  expect(labels().slice(0, 2)).toEqual(['在对话里引用', '存成一个文件，可导入别的工程']);
  await app.closeMenu();
  // two picked, right-clicked on one of them: for both, and no 打开
  await app.press('id:item-composition-teaser');
  await app.keyboard.down('mod');
  await app.press('id:item-composition-teaser-slash');
  await app.keyboard.up('mod');
  await app.rightClick('id:item-composition-teaser-slash');
  expect(labels().slice(0, 3)).toEqual(['在对话里引用这 2 个', '把 2 个合成导出为视频…', '把 2 项各存成一个文件，可导入别的工程']);
  await app.closeMenu();
  // a row outside what is picked: that row alone
  await app.rightClick('id:item-media-media/aurora.webp');
  expect(labels()[0]).toBe('打开');
}, 60000);
