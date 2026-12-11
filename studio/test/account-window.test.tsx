import { expect, open, test } from 'nsh/test';

test('a sign-in confirmed after the focus moved finishes in the window that started it', async () => {
  const app = await open('./account-window-entry.tsx');
  await app.keyboard.press('f5');
  await app.press('id:sign-in-go');
  await app.waitFor('id:sign-in-code');
  expect(app.texts()).toContain('editor/hub_sign_in/{}');
  await app.keyboard.press('f6');
  await app.waitFor('text:calls/2', { timeout: 5000 });
  expect(app.texts()).toContain('editor/hub_sign_in_check/{"device_code":"dev-1"}');
  await app.keyboard.press('f8');
  await app.waitFor('text:next/editor');
  await app.waitFor('id:sign-in-code', { state: 'gone' });
  expect(app.texts().some((t: string) => t.startsWith('editor notice/') && t.includes('Di'))).toBe(true);
  expect(app.texts()).toContain('other notice/');
});

test('signing out tells the window it was asked from, wherever the focus is when the Hub answers', async () => {
  const app = await open('./account-window-entry.tsx');
  await app.keyboard.press('f7');
  await app.waitFor('text:calls/1');
  expect(app.texts()).toContain('editor/hub_sign_out/{}');
  await app.keyboard.press('f6');
  await app.keyboard.press('f8');
  await app.waitUntil(() => app.texts().some((t: string) => t.startsWith('editor notice/') && t.length > 'editor notice/'.length));
  expect(app.texts()).toContain('other notice/');
});

test('an invite code redeemed after the focus moved tells the window it was typed in', async () => {
  const app = await open('./account-window-entry.tsx');
  await app.type('id:creator-code', 'MOGA-DI01-CODE');
  await app.press('id:creator-submit');
  await app.waitUntil(() => app.texts().some((t: string) => t.startsWith('editor/hub_creator/')));
  expect(app.texts()).toContain('editor/hub_creator/{"code":"MOGA-DI01-CODE"}');
  await app.keyboard.press('f6');
  await app.keyboard.press('f8');
  await app.waitUntil(() => app.texts().some((t: string) => t.startsWith('editor notice/') && t.length > 'editor notice/'.length));
  expect(app.texts()).toContain('other notice/');
});
