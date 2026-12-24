// Search's index in the web version (web/src/search-db.ts, #2437): SQLite's WebAssembly build with the same FTS5 trigram
// queries as the desktop, its databases in browser storage (the opfs-sahpool VFS), so after a reload a search finds what
// it found before from the index kept, and two tabs on one project take turns with it and both find what either wrote.
// With the engine in the page (?engine=page), where that VFS cannot run, the index is in memory and finds the same.
// Builds the tab like web-tabs.test.ts (MOGA_WEB_DIST reuses one).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import type { Page } from 'playwright';
import { op } from './web-composition.ts';
import { launchChromium } from './web-chromium.ts';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-search-'));
const real = process.env.MOGA_WEB_DIST;
const dist = real ? path.resolve(real) : path.join(tmp, 'dist');
if (!real) {
  const app = path.join(tmp, 'studio', 'stand-in');
  fs.mkdirSync(app, { recursive: true });
  fs.writeFileSync(
    path.join(app, 'index.html'),
    '<!doctype html><html lang="en"><head><title>stand-in</title></head><body><script type="module" src="nsh-start.0123456789abcdef.js"></script></body></html>',
  );
  fs.writeFileSync(path.join(app, 'nsh-start.0123456789abcdef.js'), '');
  process.env.MOGA_WEB_STUDIO = path.join(tmp, 'studio');
  await build({ configFile: path.join(repo, 'web/vite.config.ts'), logLevel: 'error', build: { outDir: dist } });
}
const server = await preview({
  configFile: path.join(repo, 'web/vite.config.ts'),
  logLevel: 'error',
  build: { outDir: dist },
  preview: { port: 0, host: '127.0.0.1' },
});
const base = server.resolvedUrls!.local[0]!;
const browser = await launchChromium();
after(async () => {
  await browser.close();
  await server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const started = (page: Page) => page.waitForFunction(() => (globalThis as { mogaInPage?: boolean }).mogaInPage === true, null, { timeout: 60_000 });
/** A composition that says one line: a search for words finds the composition by the words of its texts. */
const put = (page: Page, name: string, text: string) =>
  op(page, 'put_composition', {
    name,
    tsx: `export default (
  <Composition id="${name}" width={1920} height={1080} fps={30} duration={2}>
    <Text id="line" text="${text}" />
  </Composition>
);
`,
  });
/** The compositions a search finds. */
async function found(page: Page, q: string) {
  const r = await op(page, 'search', { q });
  assert.ok(r.ok, r.error);
  return (r.result as { kind: string; id: string }[])
    .filter((h) => h.kind === 'composition')
    .map((h) => h.id)
    .sort();
}
/** The files the index keeps in browser storage. */
const kept = (page: Page) =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const names: string[] = [];
    try {
      for await (const [name] of (await root.getDirectoryHandle('.moga-search')) as unknown as AsyncIterable<[string]>) names.push(name);
    } catch {
      return 0;
    }
    return names.length;
  });

const LINES: [string, string][] = [
  ['boil', '先把水烧开'],
  ['heat', '水温到九十二度'],
  ['pour', '再慢慢倒进滤杯'],
];
const putAll = async (page: Page) => {
  for (const [name, text] of LINES) assert.ok((await put(page, name, text)).ok);
};

test('the index is kept between visits, and two tabs take turns with it', { timeout: 240_000 }, async () => {
  const context = await browser.newContext();
  const a = await context.newPage();
  await a.goto(base);
  await started(a);
  await putAll(a);
  // three characters and more by the trigram index, fewer by LIKE, and a line by its pinyin
  assert.deepEqual(await found(a, '九十二度'), ['heat']);
  assert.deepEqual(await found(a, '滤杯'), ['pour']);
  assert.deepEqual(await found(a, 'shuiwen'), ['heat']);
  assert.ok((await kept(a)) > 0, 'the index is in browser storage');

  // a reload finds the same from the index kept
  await a.reload();
  await started(a);
  assert.deepEqual(await found(a, '九十二度'), ['heat']);

  // a second tab searches while the first has the index open: the first lets it go, and each finds the other's lines
  const b = await context.newPage();
  await b.goto(base);
  await started(b);
  assert.deepEqual(await found(b, '九十二度'), ['heat']);
  assert.ok((await put(b, 'wait', '闷蒸三十秒')).ok);
  assert.deepEqual(await found(b, '闷蒸三十秒'), ['wait']);
  // a has the new line once b's mirror reaches it
  await a.waitForTimeout(1500);
  assert.deepEqual(await found(a, '闷蒸三十秒'), ['wait']);
  assert.deepEqual(await found(b, '九十二度'), ['heat']);
  await context.close();
});

test('with the engine in the page the index is in memory, and finds the same', { timeout: 120_000 }, async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(base + '?engine=page');
  await started(page);
  await putAll(page);
  assert.deepEqual(await found(page, '九十二度'), ['heat']);
  assert.deepEqual(await found(page, '滤杯'), ['pour']);
  await context.close();
});
