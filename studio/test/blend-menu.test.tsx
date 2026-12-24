// The menu of a layer's blend modes opening has the preview make the shader some of them need, before one is picked
// (#2712); no other menu does. nsh test test/blend-menu.test.tsx
import { expect, open, test } from 'nsh/test';

test('opening the blend modes tells the preview', async () => {
  const app = await open('./blend-menu-entry.tsx', { locale: 'zh-CN', width: 600, height: 800, network: {} });
  const sent = () => app.texts().filter((t) => t.includes('blend-modes')).length;
  await app.press('id:tsx-layers-align-choice');
  await app.waitFor('text:center');
  expect(sent()).toBe(0);
  await app.press('text:center');
  await app.press('id:tsx-layers-blend-choice');
  await app.waitFor('text:overlay');
  await app.waitUntil(() => sent() === 1);
});
