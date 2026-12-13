// The web version reads compositions in TSX as the desktop does (docs/decisions/web.md#tsx): the engine's reader
// (moga-format's Wasm), loaded in Chromium through the alias the web build uses (web/vite.config.ts,
// web/src/node/format-load.ts), gives the same tree as Node for every TSX file of the engine's format in the
// repository, and the same canonical bytes.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';
import { parseTsx } from '../ops/tsx-parse.ts';
import { printTree } from '../core/tsx-tree.ts';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-tsx-'));
const files: string[] = [];
const walk = (d: string) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.tsx')) files.push(p);
  }
};
walk(path.join(repo, 'engine/fixture'));
walk(path.join(repo, 'engine/library'));
const texts = Object.fromEntries(files.sort().map((f) => [path.relative(repo, f), fs.readFileSync(f, 'utf8')]));

fs.writeFileSync(path.join(tmp, 'texts.json'), JSON.stringify(texts));
fs.writeFileSync(path.join(tmp, 'index.html'), '<!doctype html><script type="module" src="./main.ts"></script>');
fs.writeFileSync(
  path.join(tmp, 'main.ts'),
  `import { loadFormat as load } from ${JSON.stringify(path.join(repo, 'web/src/node/format-load.ts'))};
import { parseTsx } from ${JSON.stringify(path.join(repo, 'ops/tsx-parse.ts'))};
import { printTree } from ${JSON.stringify(path.join(repo, 'core/tsx-tree.ts'))};
import texts from './texts.json';
await load();
const out = {};
for (const [f, t] of Object.entries(texts)) {
  try { const tree = parseTsx(t); out[f] = { tree, bytes: printTree(tree) }; } catch (e) { out[f] = { error: String(e) }; }
}
globalThis.result = out;
`,
);
await build({
  root: tmp,
  logLevel: 'error',
  resolve: { alias: [{ find: /^\.\/format-load\.ts$/, replacement: path.join(repo, 'web/src/node/format-load.ts') }] },
  build: { outDir: path.join(tmp, 'dist'), target: 'es2022' },
});
const server = await preview({ root: tmp, logLevel: 'error', build: { outDir: path.join(tmp, 'dist') }, preview: { port: 0, host: '127.0.0.1' } });
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
after(async () => {
  await browser.close();
  await server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('in Chromium, every TSX file of the engine format reads to the tree Node reads, and prints the same bytes', { timeout: 120_000 }, async () => {
  assert.ok(files.length >= 50, `found ${files.length}`);
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(server.resolvedUrls!.local[0]!);
  await page.waitForFunction(() => 'result' in globalThis, null, { timeout: 90_000 });
  const got = (await page.evaluate(() => (globalThis as { result?: unknown }).result)) as Record<string, { tree?: unknown; bytes?: string; error?: string }>;
  assert.deepEqual(errors, []);
  for (const [f, t] of Object.entries(texts)) {
    const tree = parseTsx(t);
    assert.equal(got[f]?.error, undefined, `${f}: ${got[f]?.error}`);
    assert.deepEqual(got[f]!.tree, tree, `${f}: the tree differs in the browser`);
    assert.equal(got[f]!.bytes, printTree(tree), `${f}: the bytes differ in the browser`);
  }
  await page.close();
});
