// The format dialog's save, when the focus moves to another window while it runs: the size and the new background
// are written to the composition the dialog was opened on, in its own project, and it says so there.
// nsh test --target web test/format-window.test.tsx (requests answered by the test).
import { expect, open, test } from 'nsh/test';

const base = 'http://127.0.0.1:8790/p/editor/api/ops/';
const meta = { width: 1080, height: 1080, fps: 30, duration: 5, theme: 'light', background: '{md.sys.color.surface}' };
const ok = (result: unknown, delay = 0) => ({ delay, body: { ok: true, result } });
// some of what a refresh reads after the save
const reads = Object.fromEntries(['list_examples', 'list_templates', 'list_references', 'list_media'].map((op) => ['POST ' + base + op, ok([])]));

test('a format saved while the focus moves keeps to the composition and window it was opened in', async () => {
  const app = await open('./format-window-entry.tsx', {
    network: {
      ...reads,
      ['POST ' + base + 'get_composition']: ok({ version: 3, meta, elements: [] }),
      ['POST ' + base + 'set_format']: ok({ composition: 'editor-comp', meta }, 600),
      ['POST ' + base + 'put_composition']: ok({ version: 3, meta, elements: [] }),
    },
  });
  await app.keyboard.press('f5');
  await app.waitFor('id:ground-primary-container', { timeout: 10000 });
  await app.press('id:ground-primary-container');
  await app.press('id:format-save');
  await app.keyboard.press('f6');
  await app.waitUntil(() => app.requests().some((r) => r.url.endsWith('/put_composition')), { timeout: 10000 });
  const calls = app.requests().filter((r) => r.url.includes('/api/ops/') && !r.url.endsWith('/get_composition'));
  expect(calls.slice(0, 2).map((r) => [r.url, JSON.parse(r.body!)])).toEqual([
    [base + 'set_format', { composition: 'editor-comp', width: 1920, height: 1080, fps: 30 }],
    // the background is written into the composition as it reads after the new size (this test answers the old one)
    [
      base + 'put_composition',
      { name: 'editor-comp', composition: { version: 3, meta: { ...meta, background: '{md.sys.color.primary-container}' }, elements: [] } },
    ],
  ]);
  // the refresh after it reads the editor's project too (the test answers only some of its reads)
  await app.waitUntil(() => app.requests().some((r) => r.url.endsWith('/timeline')), { timeout: 10000 });
  expect(app.requests().some((r) => r.url.includes('/p/other/'))).toBe(false);
  expect(app.texts()).toContain('other/');
});

test('a refused format shows its reason in the dialog that asked', async () => {
  const app = await open('./format-window-entry.tsx', {
    network: {
      ['POST ' + base + 'get_composition']: ok({ version: 3, meta, elements: [] }),
      ['POST ' + base + 'set_format']: { delay: 400, body: { ok: false, error: 'invalid input for set_format: fps must be <= 120' } },
    },
  });
  await app.keyboard.press('f5');
  await app.waitFor('id:format-save', { timeout: 10000 });
  await app.press('id:format-save');
  await app.keyboard.press('f6');
  await app.waitFor('text:invalid input for set_format: fps must be <= 120', { timeout: 10000 });
  expect(app.requests().some((r) => r.url.endsWith('/put_composition'))).toBe(false);
});
