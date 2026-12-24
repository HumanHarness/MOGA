// The list of conversations read again while it shows (watchSessions reads it as it opens, and on while one is
// answering) keeps its rows: a row made again while a click is on its way to it never hears the click.
import { expect, open, test } from 'nsh/test';

test('the conversations read again keep their rows', async () => {
  const app = await open('./sessions-list-entry.tsx', { platform: 'macos', width: 500, height: 700, locale: 'zh-CN' });
  await app.waitFor('text:at first');
  // what the platform was sent for a press on `button` and what it changed
  const sent = async (button: string) => {
    const before = (await app.workCounts()).mountItems;
    await app.press(`id:${button}`);
    await app.wait(300);
    return (await app.workCounts()).mountItems - before;
  };
  expect(await sent('same')).toBe(0);
  // one row's words: all six rows made again are hundreds of items
  expect((await sent('further')) < 10).toBe(true);
  await app.waitFor('text:further on');
});
