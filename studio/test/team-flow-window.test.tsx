// The Team dialog's steps stay in the window that opened it: an organization made while another project window has the
// focus moves that window's dialog on to paying, one read to pay for opens there, and a refusal is told there.
// nsh test --target web test/team-flow-window.test.tsx
import { expect, open, test } from 'nsh/test';

test('an organization made after the focus moved goes on to paying in the window that made it', async () => {
  const app = await open('./team-flow-window-entry.tsx');
  await app.keyboard.press('f5');
  await app.waitFor('id:team-step-start');
  await app.type('id:team-name', 'Studio Di');
  await app.press('id:team-next');
  await app.waitUntil(() => app.texts().some((t: string) => t.startsWith('editor/hub_org_create/')));
  expect(app.texts()).toContain('editor/hub_org_create/{"name":"Studio Di"}');
  await app.keyboard.press('f6');
  await app.keyboard.press('f8');
  await app.waitFor('id:team-step-pay', { timeout: 5000 });
  expect(app.texts()).toContain('other error/');
});

test('an organization the Hub refused says why in the window that asked', async () => {
  const app = await open('./team-flow-window-entry.tsx');
  await app.keyboard.press('f5');
  await app.type('id:team-name', 'Taken');
  await app.press('id:team-next');
  await app.waitUntil(() => app.texts().some((t: string) => t.startsWith('editor/hub_org_create/')));
  await app.keyboard.press('f6');
  await app.keyboard.press('f8');
  await app.waitUntil(() => app.texts().some((t: string) => t.startsWith('editor error/') && t.includes('that name is taken')));
  expect(app.texts()).toContain('other error/');
  expect(app.shows('id:team-step-start')).toBe(true);
});

test('an organization opened to pay for, read after the focus moved, opens at paying in the window that asked', async () => {
  const app = await open('./team-flow-window-entry.tsx');
  await app.keyboard.press('f7');
  await app.waitUntil(() => app.texts().some((t: string) => t.startsWith('editor/hub_org/')));
  expect(app.texts()).toContain('editor/hub_org/{"id":"org_1"}');
  await app.keyboard.press('f6');
  await app.keyboard.press('f8');
  await app.waitFor('id:team-step-pay', { timeout: 5000 });
  expect(app.texts()).toContain('other error/');
});
