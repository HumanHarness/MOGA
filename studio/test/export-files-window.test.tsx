// The 导出 menu's files, asked for in one window while the focus moves to another: every
// request goes to the asking window's project, and its rows, saved path and problems stay in that window.
// nsh test --target web test/export-files-window.test.tsx (requests answered by the test).
import { expect, open, test } from 'nsh/test';

const base = 'http://127.0.0.1:8790/p/editor/api/ops/';
const ok = (result: unknown, delay = 300) => ({ delay, body: { ok: true, result } });
const packed = { file: '/p/out/packages/price-ticker-1.2.4.mogapkg', bytes: 2048, files: ['component.js', 'schema.json'], previews: [] };

test('files exported from one window are written in its project and listed there', async () => {
  const app = await open('./export-files-entry.tsx', {
    network: {
      ['POST ' + base + 'pack_component']: ok(packed),
      ['POST ' + base + 'export_item']: ok({ bundle: 'out/exports/title.moga', files: 1, components: [], media: [], languages: [], presets: [], tokens: [] }),
      ['POST ' + base + 'pack_project']: ok({ file: '/p/out/editor.moga', bytes: 4096 }),
    },
  });
  await app.keyboard.press('f5');
  await app.waitFor('text:saved//p/out/editor.moga', { timeout: 10000 });
  expect(app.texts()).toContain('editor/component:done:price-ticker-1.2.4.mogapkg:2048,composition:done:title.moga:,project:done:editor.moga:4096');
  expect(app.texts()).toContain('other/');
  expect(app.texts()).toContain('other saved/');
  const calls = app.requests().filter((r) => r.url.includes('/api/ops/'));
  expect(calls.every((r) => r.url.startsWith(base))).toBe(true);
  expect(calls.map((r) => [r.url.slice(base.length), JSON.parse(r.body!)])).toEqual([
    ['pack_component', { tag: 'price-ticker' }],
    ['export_item', { kind: 'composition', name: 'title' }],
    ['pack_project', {}],
  ]);
});

test('a refused export marks its own row failed with the reason, in the window that asked', async () => {
  const app = await open('./export-files-entry.tsx', {
    network: {
      ['POST ' + base + 'pack_component']: { delay: 300, body: { ok: false, error: 'unknown component "price-ticker"', ref: 'E-1234' } },
      ['POST ' + base + 'export_item']: { delay: 300, body: { ok: false, error: 'composition "title" not found' } },
      ['POST ' + base + 'pack_project']: ok({ file: '/p/out/editor.moga', bytes: 4096 }),
    },
  });
  await app.keyboard.press('f5');
  await app.waitFor('text:saved//p/out/editor.moga', { timeout: 10000 });
  expect(app.texts()).toContain(
    'editor/component:failed:price-ticker.mogapkg::unknown component "price-ticker",composition:failed:title.moga::composition "title" not found,project:done:editor.moga:4096',
  );
  expect(app.texts()).toContain('other/');
  expect(app.requests().filter((r) => r.url.endsWith('/pack_component')).length).toBe(1);
});
