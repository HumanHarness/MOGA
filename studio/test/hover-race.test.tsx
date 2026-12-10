import { expect, open, test } from 'nsh/test';

test('late stage and row hover answers stay cleared across a divider drag and release', async () => {
  const app = await open('./hover-race-entry.tsx', { width: 1100, height: 780, locale: 'zh-CN' });
  const handle = 'label:调整标签栏宽度';
  await app.waitFor(handle);
  await app.keyboard.press('f6');
  await app.keyboard.press('f7');
  await app.waitFor('text:ground');
  await app.drag(handle, { x: -390, y: 0 });
  await app.waitFor('text:clear during drag');
  await app.keyboard.press('f7');
  expect(app.shows('text:clear')).toBe(true);

  // A new hover after release wins even if an older canvas or row reply arrives last.
  await app.keyboard.press('f8');
  await app.keyboard.press('f7');
  await app.waitFor('text:title');
  await app.hover('id:row');
  await app.drag(handle, { x: 170, y: 0 });
  await app.keyboard.press('f9');
  expect(app.shows('text:clear')).toBe(true);
  await app.hover('id:row');
  await app.keyboard.press('f9');
  await app.waitFor('text:row');
});
