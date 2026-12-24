// The composer goes with its panel while its editor still has a change to tell of: nothing is read from an editor that
// has gone, and what was put in is there when the conversation comes back.
import { expect, test } from 'nsh/test';
import { open } from './studio';

test('the composer goes as it changes', async () => {
  const app = await open('./composer-gone-entry.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }) },
  });
  await app.waitFor('id:composer', { timeout: 20000 });
  await app.keyboard.press('f6');
  await app.waitFor('id:panel-library', { timeout: 5000 });
  await app.waitUntil(() => !app.shows('id:composer'), { timeout: 5000 });
  await app.press('id:rail-chat');
  await app.waitFor('id:composer', { timeout: 5000 });
  expect(app.texts().some((t) => t.includes('teaser'))).toBe(true);
}, 60000);
