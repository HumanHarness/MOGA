// Creating layer and track compositions from the New Composition modal, and opening it via the new-composition shortcut
// (alt+n on web, mod+n on desktop), with guards for no project, read-only projects and already-open dialogs.
// nsh test --target web test/format-new-track.test.tsx
import { expect, open, test } from 'nsh/test';

const base = 'http://127.0.0.1:8790/p/editor/api/ops/';
const ok = (result: unknown) => ({ body: { ok: true, result } });
const projectInfo = {
  id: 'editor',
  dir: 'editor',
  name: 'editor',
  compositions: [{ name: 'cut', title: 'cut', format: 'tsx' }],
  assets: [],
  langs: [],
  tokens: 0,
};
const reads = {
  ['POST ' + base + 'info']: ok(projectInfo),
  ['POST ' + base + 'list_examples']: ok([]),
  ['POST ' + base + 'list_templates']: ok([]),
  ['POST ' + base + 'list_references']: ok([]),
  ['POST ' + base + 'list_media']: ok([]),
  ['POST ' + base + 'timeline_rows']: ok({ version: null, layout: 'tracks', fps: 30, duration: 5, rows: [{ id: 'v1', label: '1', clips: [] }] }),
  ['POST ' + base + 'get_composition']: ok({ path: 'compositions/cut.tsx', text: '', tree: { $tsx: 1, tops: [], form: 'value', root: [] } }),
};

test('new-composition shortcut opens the modal, creates a track composition, and resets to layers on reopen', async () => {
  const app = await open('./format-new-track-entry.tsx', {
    locale: 'zh-CN',
    network: {
      ...reads,
      ['POST ' + base + 'new_composition']: ok({
        name: 'cut',
        path: 'compositions/cut.tsx',
        meta: { width: 1920, height: 1080, fps: 30, duration: 5 },
      }),
    },
  });

  // Web shortcut (alt+n) opens the New Composition modal
  await app.keyboard.press('alt+n');
  await app.waitFor('id:format-dialog', { timeout: 10000 });
  await app.waitFor('id:format-kind-layers');
  await app.waitFor('id:format-kind-tracks');
  expect(app.texts()).toContain('mode/new');

  // Choose Track composition, enter a name, and create
  await app.press('id:format-kind-tracks');
  await app.type('id:format-name', 'cut');
  await app.press('id:format-save');
  await app.waitFor('id:format-dialog', { timeout: 10000, state: 'gone' });

  const newCalls = app.requests().filter((r) => r.url === base + 'new_composition');
  expect(newCalls.length).toBe(1);
  expect(JSON.parse(newCalls[0]!.body!)).toEqual({
    name: 'cut',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 5,
    background: 'transparent',
    timeline: 'tracks',
  });
  // Opens the newly created TSX composition in a TSX tab immediately
  await app.waitUntil(() => app.texts().includes('tab/tsx:compositions/cut.tsx'), { timeout: 10000 });

  // Reopening the modal resets back to Layer composition (default)
  await app.keyboard.press('alt+n');
  await app.waitFor('id:format-dialog', { timeout: 10000 });
  await app.type('id:format-name', 'motion');
  await app.press('id:format-save');
  await app.waitFor('id:format-dialog', { timeout: 10000, state: 'gone' });

  const allNewCalls = app.requests().filter((r) => r.url === base + 'new_composition');
  expect(allNewCalls.length).toBe(2);
  expect(JSON.parse(allNewCalls[1]!.body!)).toEqual({
    name: 'motion',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 5,
    background: 'transparent',
  });
});

test('new-composition shortcut respects guards and edit mode hides the kind selector', async () => {
  const app = await open('./format-new-track-entry.tsx', {
    locale: 'zh-CN',
    network: reads,
  });

  // No project open: shortcut does nothing
  await app.keyboard.press('f6');
  await app.keyboard.press('alt+n');
  await app.wait(200);
  expect(app.texts()).toContain('mode/closed');

  // Read-only project: shortcut does nothing
  await app.keyboard.press('f7');
  await app.keyboard.press('alt+n');
  await app.wait(200);
  expect(app.texts()).toContain('mode/closed');

  // Writable project again, but another dialog (export) is open: shortcut does nothing
  await app.keyboard.press('f8');
  await app.keyboard.press('f9');
  await app.keyboard.press('alt+n');
  await app.wait(200);
  expect(app.texts()).toContain('mode/closed');
  await app.keyboard.press('f9');

  // Edit mode hides the kind selector, and shortcut does not switch an open edit dialog to new
  await app.keyboard.press('f5');
  await app.waitFor('id:format-dialog', { timeout: 10000 });
  expect(app.texts()).toContain('mode/edit');
  expect(app.shows('id:format-kind-bar')).toBe(false);
  await app.keyboard.press('alt+n');
  await app.wait(200);
  expect(app.texts()).toContain('mode/edit');
});
