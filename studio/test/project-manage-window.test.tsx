import { expect, open, test } from 'nsh/test';

test('a copy named after the focus moved keeps its request, notice and reload in the window that opened the menu', async () => {
  const app = await open('./project-manage-entry.tsx', { locale: 'en' });
  await app.keyboard.press('f9');
  await app.waitFor('id:ask-name');
  await app.clear('id:ask-name');
  await app.type('id:ask-name', 'Harbor cut');
  await app.keyboard.press('f6');
  await app.press('id:ask-first-yes');
  await app.waitFor('text:calls/1');
  expect(app.texts()).toContain('duplicate_project/{"id":"p0123456789","name":"Harbor cut"}');
  await app.keyboard.press('f8');
  await app.waitFor('text:reload/editor');
  expect(app.texts().some((t: string) => t.startsWith('editor note/') && t.includes('Harbor cut'))).toBe(true);
  expect(app.texts()).toContain('other note/');
});

test('taking a project off the list and moving it close it everywhere and report in the menu window', async () => {
  const app = await open('./project-manage-entry.tsx', { locale: 'en' });
  await app.keyboard.press('f10');
  await app.waitFor('text:calls/1');
  expect(app.texts()).toContain('forget_project/{"id":"p0123456789","close":true}');
  await app.keyboard.press('f6');
  await app.keyboard.press('f8');
  await app.waitFor('text:reload/editor');
  await app.keyboard.press('f11');
  await app.waitFor('text:calls/2');
  expect(app.texts()).toContain('move_project/{"id":"p0123456789","folder":"/films/elsewhere","close":true}');
  await app.keyboard.press('f8');
  await app.waitUntil(() => app.texts().some((t: string) => t.startsWith('editor note/') && t.includes('elsewhere')));
  expect(app.texts()).toContain('other note/');
});
