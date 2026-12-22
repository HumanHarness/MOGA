// A project still in JSON is converted to TSX in the web version when it opens, as moga serve converts it
// (ops/registry/convert-project.ts convertOnOpen; web/src/moga.ts contextOf). The tab's build is opened in Chromium with
// a stand-in Studio: it writes a composition in JSON, the page loads again from what the tab kept, and the first
// operation finds the composition in TSX, its JSON kept aside. The Studio asks for its list of projects first, which
// reads none of the project's files: the conversion waits until they are there (issue #2413).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { launchChromium } from './web-chromium.ts';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-convert-'));
const app = path.join(tmp, 'studio', 'stand-in');
fs.mkdirSync(app, { recursive: true });
fs.writeFileSync(
  path.join(app, 'index.html'),
  '<!doctype html><html lang="en"><head><title>stand-in</title><link rel="manifest" href="/manifest.json"></head><body><script type="module" src="nsh-start.0123456789abcdef.js"></script></body></html>',
);
const doc = {
  version: 2,
  meta: { width: 1920, height: 1080, fps: 30, duration: 2 },
  elements: [
    {
      id: 'title',
      type: 'text',
      start: 0,
      end: 2,
      props: { text: 'Hello', x: 960, y: 540, fontSize: 120 },
      anim: [{ prop: 'opacity', from: 0, to: 1, at: 0, dur: 0.5 }],
    },
  ],
};
// the first load writes the composition in JSON; the next one only asks, the list of projects before the project
fs.writeFileSync(
  path.join(app, 'nsh-start.0123456789abcdef.js'),
  `document.body.insertAdjacentHTML('beforeend', '<div class="nsh-root"></div>');
const op = async (name, input) => (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
globalThis.op = op;
globalThis.standIn = localStorage.getItem('wrote')
  ? op('list_projects', {}).then(() => op('read_tsx', {}))
  : op('put_composition', { name: 'in-json', composition: ${JSON.stringify(doc)} }).then((r) => (localStorage.setItem('wrote', '1'), r));
`,
);
process.env.MOGA_WEB_STUDIO = path.join(tmp, 'studio');
const dist = path.join(tmp, 'dist');
await build({ configFile: path.join(repo, 'web/vite.config.ts'), logLevel: 'error', build: { outDir: dist } });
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

type Answer = { ok: boolean; result?: any; error?: string };
const standIn = async (page: import('playwright').Page): Promise<Answer> => {
  await page.waitForFunction(() => !!(globalThis as { standIn?: unknown }).standIn, null, { timeout: 90_000 });
  return page.evaluate(() => (globalThis as unknown as { standIn: Promise<Answer> }).standIn);
};

test('a composition in JSON is in TSX when the project opens again in the tab', { timeout: 180_000 }, async () => {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  const wrote = await standIn(page);
  assert.ok(wrote.ok, wrote.error);
  // what the tab keeps reaches its storage (web/src/store.ts flush) before the page goes
  await page.waitForTimeout(3000);
  await page.reload();
  const read = await standIn(page);
  assert.ok(read.ok, read.error);
  assert.deepEqual(read.result.compositions, ['compositions/in-json.tsx']);
  const tsx = (await page.evaluate(() =>
    (globalThis as unknown as { op: (n: string, i: unknown) => Promise<Answer> }).op('read_tsx', { path: 'compositions/in-json.tsx' }),
  )) as Answer;
  assert.match(tsx.result.text, /<Text id="title" text="Hello"/);
  assert.deepEqual(errors, []);
  await page.close();
});
