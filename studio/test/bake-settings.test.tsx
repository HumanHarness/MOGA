import { expect, open, test } from 'nsh/test';

test('switching back confirms the current files and retries only the interrupted missing second', async () => {
  const app = await open('./bake-settings-entry.tsx');
  await app.keyboard.press('f4');
  await app.waitFor('text:half ready [0,1]');
  await app.keyboard.press('f6');
  await app.waitFor('text:quarter checking []');
  await app.keyboard.press('f5');
  await app.waitFor('text:half checking []');
  // A late reply for quarter must not replace half's progress, even briefly.
  await app.keyboard.press('f7');
  expect(app.shows('text:half checking []')).toBe(true);
  await app.keyboard.press('f7');
  await app.waitFor('text:half ready [0]');
  await app.waitFor('text:bakes [0.5/0.5/en/1]', { timeout: 10000 });
  await app.keyboard.press('f8');
  await app.waitFor('text:half ready [0,1]', { timeout: 15000 });
  expect(app.shows('text:progress [0,0,0.5]')).toBe(true);
  expect(app.shows('text:bakes [0.5/0.5/en/1,0.5/0.5/en/1]')).toBe(true);
});

test('a partial gray bar follows the visible frames and demand keeps the latest scrub', async () => {
  const app = await open('./bake-settings-entry.tsx');
  await app.keyboard.press('f9');
  await app.waitFor('text:needs [] ranges [0-1]');
  await app.keyboard.press('f10');
  await app.waitFor('text:needs [5] ranges [0-1]');
  await app.keyboard.press('f7');
  await app.waitFor('text:needs [5,12] ranges [0-1,5-6]');
  await app.keyboard.press('f7');
  await app.waitFor('text:needs [5,12] ranges [0-1,5-6,12-13]');
});

test('switching the device preference updates the active bake without reopening the project', async () => {
  const app = await open('./bake-settings-entry.tsx');
  await app.keyboard.press('f11');
  await app.waitFor('text:modes [segments] showing segments');
  await app.keyboard.press('f12');
  await app.waitFor('text:modes [segments,frames] showing frames');
  await app.keyboard.press('f12');
  await app.waitFor('text:modes [segments,frames,segments] showing segments');
});
