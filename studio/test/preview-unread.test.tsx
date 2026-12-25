// While a project is still being read, the preview does not say it has no composition: only once it is read and has none.
import { expect, open, test } from 'nsh/test';

const EMPTY = '这个工程还没有合成';

test('the preview says a project has no composition only once it has read it', async () => {
  const app = await open('./preview-unread-entry.tsx', { platform: 'macos', locale: 'zh-CN', width: 900, height: 700 });
  await app.waitFor('id:preview-around', { timeout: 10000 });
  expect(app.texts()).not.toContain(EMPTY);
  await app.keyboard.press('f1');
  await app.waitFor(`text:${EMPTY}`, { timeout: 5000 });
});
