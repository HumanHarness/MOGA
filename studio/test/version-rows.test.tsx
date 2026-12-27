// The versions read again while History shows (every change of the project reads them, and opening History does) keep
// their rows: a row made again while a click is on its way to it never hears the click.
import { expect, open, test } from 'nsh/test';

test('the versions read again keep their rows', async () => {
  const app = await open('./version-rows-entry.tsx', { platform: 'macos', width: 500, height: 700, locale: 'zh-CN' });
  await app.waitFor('id:version-v5');
  // what the platform was sent for a press on `button` and what it changed
  const sent = async (button: string) => {
    const before = (await app.workCounts()).mountItems;
    await app.press(`id:${button}`);
    await app.wait(300);
    return (await app.workCounts()).mountItems - before;
  };
  expect(await sent('same')).toBe(0);
  await app.press('id:newer');
  await app.waitFor('id:version-v6');
});
