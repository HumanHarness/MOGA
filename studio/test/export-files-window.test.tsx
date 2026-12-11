// The 导出 menu's files and the slide deck export, asked for in one window while the focus moves to another: every
// request goes to the asking window's project, and its rows, saved path and problems stay in that window.
// nsh test --target web test/export-files-window.test.tsx (requests answered by the test).
import { expect, open, test } from 'nsh/test';

const base = 'http://127.0.0.1:8790/p/editor/api/ops/';
const ok = (result: unknown, delay = 300) => ({ delay, body: { ok: true, result } });
const packed = { file: '/p/out/packages/price-ticker-1.2.4.mogapkg', bytes: 2048, files: ['component.js', 'schema.json'], previews: [] };

test('files exported from one window are written in its project and listed there', async () => {
  const app = await open('./export-files-entry.tsx', {
    network: {
      ['POST ' + base + 'list_components']: ok({
        tag: 'price-ticker',
        source: 'project',
        package: { name: 'price-ticker', version: '1.2.3', modified: true },
        files: [],
        code: '',
      }),
      ['POST ' + base + 'pack_component']: ok(packed),
      ['POST ' + base + 'export_item']: ok({ bundle: 'out/exports/title.moga', files: 1, components: [], media: [], languages: [], presets: [], tokens: [] }),
      ['POST ' + base + 'pack_project']: ok({ file: '/p/out/editor.moga', bytes: 4096 }),
    },
  });
  await app.keyboard.press('f5');
  await app.waitFor('text:saved//p/out/editor.moga', { timeout: 10000 });
  expect(app.texts()).toContain('editor/component:done:price-ticker-1.2.4.mogapkg:2048,asset:done:title.moga:,project:done:editor.moga:4096');
  expect(app.texts()).toContain('other/');
  expect(app.texts()).toContain('other saved/');
  const calls = app.requests().filter((r) => r.url.includes('/api/ops/'));
  expect(calls.every((r) => r.url.startsWith(base))).toBe(true);
  expect(calls.map((r) => [r.url.slice(base.length), JSON.parse(r.body!)])).toEqual([
    ['list_components', { tag: 'price-ticker' }],
    ['pack_component', { tag: 'price-ticker', version: '1.2.4' }],
    ['export_item', { kind: 'asset', name: 'title' }],
    ['pack_project', {}],
  ]);
});

test('a refused export marks its own row failed with the reason, in the window that asked', async () => {
  const app = await open('./export-files-entry.tsx', {
    network: {
      ['POST ' + base + 'list_components']: { delay: 300, body: { ok: false, error: 'unknown component "price-ticker"', ref: 'E-1234' } },
      ['POST ' + base + 'export_item']: { delay: 300, body: { ok: false, error: 'asset "title" not found' } },
      ['POST ' + base + 'pack_project']: ok({ file: '/p/out/editor.moga', bytes: 4096 }),
    },
  });
  await app.keyboard.press('f5');
  await app.waitFor('text:saved//p/out/editor.moga', { timeout: 10000 });
  expect(app.texts()).toContain(
    'editor/component:failed:price-ticker.mogapkg::unknown component "price-ticker",asset:failed:title.moga::asset "title" not found,project:done:editor.moga:4096',
  );
  expect(app.texts()).toContain('other/');
  expect(app.requests().some((r) => r.url.endsWith('/pack_component'))).toBe(false);
});

test('a slide deck is written in the asking window, and its problem shows there', async () => {
  const app = await open('./export-files-entry.tsx', {
    network: { ['POST ' + base + 'export_html']: ok({ out: 'out/Deck.html', playback: 'moga-stage', fps: 30, pages: [{ from: 0, to: 90 }] }) },
  });
  await app.keyboard.press('f6');
  await app.waitFor('text:deck/done', { timeout: 10000 });
  expect(app.texts()).toContain('saved/out/Deck.html');
  expect(app.texts()).toContain('other saved/');
  const call = app.requests().find((r) => r.url.endsWith('/export_html'))!;
  expect([call.url, JSON.parse(call.body!)]).toEqual([
    base + 'export_html',
    { composition: 'main', theme: 'dark', out: 'out/Deck.html', allow_components: false },
  ]);
});

test('a refused slide deck reports the reason to the window that asked', async () => {
  const app = await open('./export-files-entry.tsx', {
    network: { ['POST ' + base + 'export_html']: { delay: 300, body: { ok: false, error: 'name the output <name>.html' } } },
  });
  await app.keyboard.press('f6');
  await app.waitFor('text:deck/problem name the output <name>.html', { timeout: 10000 });
  expect(app.texts()).toContain('saved/');
});
