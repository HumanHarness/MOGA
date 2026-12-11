import { expect, open, test } from 'nsh/test';

const field = 'id:project-settings-name';
const save = 'id:project-settings-save';

test('a later read leaves the reopened settings and its edited name in place', async () => {
  const app = await open('./project-settings-entry.tsx');
  await app.keyboard.press('f5');
  await app.waitFor(field);
  await app.press('id:project-settings-cancel');
  await app.waitFor(field, { state: 'gone' });
  await app.keyboard.press('f5');
  await app.clear(field);
  await app.type(field, 'Draft');
  await app.keyboard.press('f9');
  await app.waitUntil(() => app.value('id:project-settings-about') === 'about 2');
  await app.keyboard.press('f8');
  expect(app.value(field)).toBe('Draft');
  expect(app.value('id:project-settings-about')).toBe('about 2');
});

test('an about cleared before the read finishes stays empty while the name loads', async () => {
  const app = await open('./project-settings-entry.tsx');
  await app.keyboard.press('f5');
  await app.waitFor(field);
  await app.type('id:project-settings-about', 'Temporary');
  await app.clear('id:project-settings-about');
  await app.keyboard.press('f8');
  await app.waitUntil(() => app.value(field) === 'read 1');
  expect(app.value('id:project-settings-about')).toBe('');
  await app.press(save);
  await app.waitFor('text:calls/2');
  expect(app.texts()).toContain('editor/project_settings/{"name":"read 1","about":""}');
  await app.keyboard.press('f8');
  await app.waitFor(field, { state: 'gone' });
});

test('one window saving leaves another free to save, and the old save cannot close the reopened settings', async () => {
  const app = await open('./project-settings-entry.tsx');
  await app.keyboard.press('f5');
  await app.keyboard.press('f8');
  await app.waitUntil(() => app.value(field) === 'read 1');
  await app.press(save);
  await app.waitFor('text:calls/2');
  await app.keyboard.press('f6');
  await app.keyboard.press('f5');
  await app.keyboard.press('f9');
  await app.waitUntil(() => app.value(field) === 'read 3');
  expect(app.enabled(save)).toBe(true);
  await app.keyboard.press('f6');
  await app.press('id:project-settings-cancel');
  await app.waitFor(field, { state: 'gone' });
  await app.keyboard.press('f5');
  await app.keyboard.press('f9');
  await app.waitUntil(() => app.value(field) === 'read 4');
  await app.press(save);
  await app.waitFor('text:calls/5');
  await app.keyboard.press('f8');
  expect(app.shows(field)).toBe(true);
  expect(app.enabled(save)).toBe(false);
  await app.keyboard.press('f10');
  await app.waitFor('text:Save failed');
  expect(app.enabled(save)).toBe(true);
});

test('switching projects dismisses settings and a late save cannot rename the replacement', async () => {
  const app = await open('./project-settings-entry.tsx');
  await app.keyboard.press('f5');
  await app.keyboard.press('f8');
  await app.waitUntil(() => app.value(field) === 'read 1');
  await app.press(save);
  await app.waitFor('text:calls/2');
  await app.keyboard.press('f7');
  await app.waitFor(field, { state: 'gone' });
  await app.keyboard.press('f8');
  expect(app.texts()).toContain('editor/replacement');
  expect(app.texts()).toContain('calls/2');
});

test('Home keeps the rename request, notice and reload in the window that opened the menu', async () => {
  const app = await open('./project-settings-entry.tsx', { locale: 'zh-CN' });
  await app.keyboard.press('f11');
  await app.waitFor('id:ask-name');
  await app.clear('id:ask-name');
  await app.type('id:ask-name', '新名字');
  await app.keyboard.press('f6');
  await app.press('id:ask-first-yes');
  await app.waitFor('text:calls/1');
  expect(app.texts()).toContain('editor/rename_project/{"id":"p0123456789","name":"新名字"}');
  await app.keyboard.press('f8');
  await app.waitFor('text:reload/editor');
  expect(app.texts().some((t: string) => t.startsWith('editor note/') && t.includes('新名字'))).toBe(true);
  expect(app.texts()).toContain('other/other');
});
