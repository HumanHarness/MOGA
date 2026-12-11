// Renaming from a menu, when the focus moves to another window while the new name is typed: the rename is asked of
// the window whose menu started it, and it says so there.
// nsh test --target web test/rename-window.test.tsx (requests answered by the test).
import { expect, open, test } from 'nsh/test';

const base = 'http://127.0.0.1:8790/p/editor/api/ops/';
const reads = Object.fromEntries(
  ['list_examples', 'list_templates', 'list_references', 'list_media'].map((op) => ['POST ' + base + op, { body: { ok: true, result: [] } }]),
);

test('a rename keeps to the window whose menu asked for it', async () => {
  const app = await open('./rename-window-entry.tsx', {
    network: {
      ...reads,
      ['POST ' + base + 'rename']: { delay: 300, body: { ok: true, result: { kind: 'composition', from: 'main', to: 'intro', updated: [] } } },
    },
  });
  await app.keyboard.press('f5');
  await app.waitFor('id:ask-name', { timeout: 10000 });
  await app.clear('id:ask-name');
  await app.type('id:ask-name', 'intro');
  await app.press('id:ask-first-yes');
  await app.waitUntil(() => app.requests().some((r) => r.url.endsWith('/rename')), { timeout: 10000 });
  const call = app.requests().find((r) => r.url.endsWith('/rename'))!;
  expect([call.url, JSON.parse(call.body!)]).toEqual([base + 'rename', { kind: 'composition', from: 'main', to: 'intro' }]);
  await app.waitUntil(() => app.texts().some((t) => t.startsWith('editor/') && t.includes('intro')), { timeout: 10000 });
  // both windows read their library when they open; after the rename only the editor's is read again
  const after = app.requests().slice(app.requests().indexOf(call));
  expect(after.filter((r) => r.url.includes('/p/other/'))).toEqual([]);
  expect(after.some((r) => r.url === base + 'browse')).toBe(true);
  expect(app.texts()).toContain('other/');
});

test('a refused rename reports its reason in the window that asked', async () => {
  const app = await open('./rename-window-entry.tsx', {
    network: { ...reads, ['POST ' + base + 'rename']: { delay: 300, body: { ok: false, error: 'composition "main" not found', ref: 'E-1234' } } },
  });
  await app.keyboard.press('f5');
  await app.waitFor('id:ask-name', { timeout: 10000 });
  await app.clear('id:ask-name');
  await app.type('id:ask-name', 'intro');
  await app.press('id:ask-first-yes');
  await app.waitUntil(() => app.texts().some((t) => t.startsWith('editor/') && t.includes('not found')), { timeout: 10000 });
  expect(app.texts()).toContain('other/');
});
