// The whole Studio left alone, its preview still loading (no window, no GPU: its cover and progress bar stay up): what
// moves is played by the platform, and the app sends nothing. One thing drawn from JS on every frame keeps the app at
// work for as long as it shows, and has the runner wait 2 s after every step of every test (#2832).
import { expect, test } from 'nsh/test';
import { open } from './studio';

test('left alone, the Studio sends nothing on its own frames', async () => {
  const app = await open('../App.tsx');
  await app.waitFor('id:stage-progress', { timeout: 20000 });
  const commits = async () => (await app.workCounts()).commits;
  // the start is over once a second goes by with nothing sent; a thing drawn on every frame never gives one
  let still = false;
  for (let was = await commits(), n = 0; !still && n < 15; n++) {
    await app.wait(1000);
    const now = await commits();
    still = now === was;
    was = now;
  }
  expect(still).toBe(true);
  const before = await commits();
  await app.wait(3000);
  const sent = (await commits()) - before;
  // a clock or a poll may send now and then; anything drawn frame by frame sends dozens a second
  expect(sent).toBeLessThan(15);
});
