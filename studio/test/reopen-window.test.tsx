// A project taken out of its own window, which stays open on the start screen (its folder was moved from there), opens
// again in a window beside it: each has an id of its own, by which the system's window, its focus and its preview are
// found. Two of one id left the new window with no picture.
import { expect, test } from 'nsh/test';
import { open } from './studio';

test('a project opened again beside the window it was closed in has a window of its own', async () => {
  const app = await open('./reopen-window-entry.tsx', {
    locale: 'zh-CN',
    width: 1440,
    height: 900,
    storage: { 'moga.settings': JSON.stringify({ ui: 'zh-CN' }) },
  });
  await app.waitFor('id:stage', { timeout: 20000 });
  await app.press('id:rail-home');
  await app.waitFor('id:launch-back');
  await app.press('id:launch-new');
  await app.type('id:launch-field', `重开 ${Date.now() % 100000}`);
  await app.press('id:launch-go');
  const own = () => app.windowIds().filter((x) => x !== 'main');
  await app.waitUntil(() => own().length === 1, { timeout: 10000 });
  const [first] = own();
  await app.waitFor('text:图层 0', { timeout: 10000 });

  await app.keyboard.press('f6');
  await app.waitFor('text:图层 0', { state: 'gone', timeout: 10000 });
  expect(own()).toEqual([first]);

  await app.keyboard.press('f7');
  await app.waitUntil(() => new Set(own()).size === 2, { timeout: 10000 });
  const again = own().find((x) => x !== first)!;
  await app.waitFor('text:图层 0', { timeout: 10000 });
  expect(app.window(again).state()?.focused).toBe(true);
}, 90000);
