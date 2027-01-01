// What a page draws is hovered and picked as any other element (features/page-pick.ts,
// docs/decisions/html-pages.md#picking-what-a-page-draws), whatever order its answers come in.
import { expect, open, test } from 'nsh/test';

const start = async () => {
  const app = await open('./page-pick-entry.tsx', { width: 600, height: 200, locale: 'zh-CN' });
  await app.waitFor('text:over nothing');
  return { app, key: (k: string) => app.keyboard.press(k), sees: (text: string) => app.waitFor(`text:${text}`, { timeout: 2000 }) };
};

test('the pointer over a page outlines the part under it, or the page on its background', async () => {
  const { key, sees } = await start();
  await key('f1');
  await sees('over page');
  await key('f2');
  await sees('over card 1');
  await key('f9');
  await key('f2');
  await sees('over page');
});

test('one click picks the part, and a hover since does not drop the click', async () => {
  const { key, sees } = await start();
  await key('f3');
  await key('f1');
  await key('f2');
  await sees('over card 1');
  await key('f4');
  await sees('picked card 1 in 100-180');
});

test('a page slow to say is picked whole at once, and its part when it says, unless something else was picked since', async () => {
  const { app, key, sees } = await start();
  await key('f3');
  await sees('picked page');
  await key('f4');
  await sees('picked card 1 in 100-180');
  await key('f8');
  await key('f3');
  await sees('picked page');
  await key('f8');
  await key('f4');
  await app.wait(200);
  expect(app.shows('text:picked nothing')).toBe(true);
});

test('Shift adds a part and takes it out again; beside another element the page is picked whole', async () => {
  const { key, sees } = await start();
  await key('f3');
  await key('f4');
  await sees('picked card 1 in 100-180');
  await key('f5');
  await key('f4');
  await sees('picked card 1, card 3 in 100-380');
  await key('f5');
  await key('f4');
  await sees('picked card 1 in 100-180');
  await key('f7');
  await sees('picked page, title');
  await key('f6');
  await key('f4');
  await sees('picked page');
});

test('once pointed at, the pages are sent to the frame the playhead rests on, and not to those it passes', async () => {
  const { app, key, sees } = await start();
  await key('f10');
  await app.wait(400);
  expect(app.shows('text:sent nowhere')).toBe(true);
  await key('f1');
  await sees('sent 1');
  await key('f10');
  await key('f10');
  await sees('sent 1, 3');
});

test('a part is outlined under the pointer while its page is picked whole, and not once it is picked itself', async () => {
  const { app, key, sees } = await start();
  await key('f6');
  await key('f4');
  await sees('picked page');
  await key('f1');
  await key('f2');
  await sees('over card 1');
  expect(app.shows('id:hovered-box')).toBe(true);
  await key('f3');
  await key('f4');
  await sees('picked card 1 in 100-180');
  expect(app.shows('id:hovered-box')).toBe(false);
});
