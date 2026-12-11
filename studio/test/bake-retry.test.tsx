import { expect, open, test } from 'nsh/test';

test('a second left live by a full disk bakes again when the playhead comes near it, a skipped one does not', async () => {
  const app = await open('./bake-retry-entry.tsx');
  await app.keyboard.press('f4');
  await app.waitFor('text:bakes [1,2] live [1,2] baked [0]', { timeout: 10000 });
  await app.keyboard.press('f5');
  await app.waitFor('text:bakes [1,2,1] live [2] baked [0,1]', { timeout: 10000 });
  // another frame of the same second asks nothing again
  await app.keyboard.press('f5');
  await new Promise((r) => setTimeout(r, 3000));
  expect(app.shows('text:bakes [1,2,1] live [2] baked [0,1]')).toBe(true);
});
