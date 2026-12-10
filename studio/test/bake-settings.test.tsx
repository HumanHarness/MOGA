import { expect, open, test } from 'nsh/test';

test('switching back shows remembered seconds immediately and bakes only what is missing from disk', async () => {
  const app = await open('./bake-settings-entry.tsx');
  await app.keyboard.press('f4');
  await app.waitFor('text:half ready [0,1]');
  await app.keyboard.press('f6');
  await app.waitFor('text:quarter checking []');
  await app.keyboard.press('f5');
  await app.waitFor('text:half checking [0,1]');
  // A late reply for quarter must not replace half's progress, even briefly.
  await app.keyboard.press('f7');
  expect(app.shows('text:half checking [0,1]')).toBe(true);
  await app.keyboard.press('f7');
  await app.waitFor('text:half ready [0]');
  await app.waitFor('text:bakes [0.5/0.5/en/1]', { timeout: 10000 });
  await app.keyboard.press('f8');
  expect(app.shows('text:progress 0')).toBe(true);
  await app.keyboard.press('f9');
  await app.waitFor('text:progress 0.5');
  await app.keyboard.press('f10');
  await app.waitFor('text:half ready [0,1]');
  expect(app.shows('text:bakes [0.5/0.5/en/1]')).toBe(true);
});
