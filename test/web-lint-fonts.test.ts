// `lint` says font/missing for a text set in a family MOGA does not draw with. In a tab the font sheets come from the
// site and the bundle (web/src/brought-sheets.ts), not from folders beside the code, and the families they bring are
// the ones the desktop knows (ops/brought-sheets.ts). The tab's build is opened in Chromium with a stand-in Studio.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, preview } from 'vite';
import { broughtSheets } from '../ops/brought-sheets.ts';
import { sheetFamilies } from '../ops/project-fonts.ts';
import { launchChromium } from './web-chromium.ts';

const repo = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-web-lint-fonts-'));
const app = path.join(tmp, 'studio', 'stand-in');
fs.mkdirSync(app, { recursive: true });
fs.writeFileSync(
  path.join(app, 'index.html'),
  '<!doctype html><html lang="en"><head><title>stand-in</title><link rel="manifest" href="/manifest.json"></head><body><script type="module" src="nsh-start.0123456789abcdef.js"></script></body></html>',
);
fs.writeFileSync(
  path.join(app, 'nsh-start.0123456789abcdef.js'),
  `document.body.insertAdjacentHTML('beforeend', '<div class="nsh-root"></div>');
const op = async (name, input) => (await fetch('/api/ops/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) })).json();
globalThis.standIn = op('lint', { composition: 'fonts' });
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

test('in a tab, lint names a font MOGA does not have, and none of those it brings', { timeout: 180_000 }, async () => {
  const families = [...new Set((await broughtSheets()).flatMap(sheetFamilies))];
  assert.ok(families.includes('Noto Sans SC'), families.join(', '));
  const texts = [...families, 'No Such Family'].map((f, i) => `    <Text id="t${i}" font="${f}" text="a" x={100} y={100} />`);
  const film = `export default (\n  <Composition id="fonts" width={640} height={360} fps={30} duration={1}>\n${texts.join('\n')}\n  </Composition>\n);\n`;
  const page = await browser.newPage();
  // the project as the tab keeps it, written while no MOGA runs there
  await page.goto(new URL('version.json', base).href);
  await page.evaluate(
    async (all) => {
      for (const [rel, text] of Object.entries(all)) {
        let d = await navigator.storage.getDirectory();
        const parts = ['moga', 'project', ...rel.split('/')];
        for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
        const w = await (await d.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
        await w.write(text);
        await w.close();
      }
    },
    { 'moga.json': JSON.stringify({ name: 'Fonts', lang: 'en', format: '5.0' }), 'compositions/fonts.tsx': film },
  );
  await page.goto(base);
  await page.waitForFunction(() => !!(globalThis as { standIn?: unknown }).standIn, null, { timeout: 90_000 });
  const said = (await page.evaluate(() => (globalThis as unknown as { standIn: Promise<unknown> }).standIn)) as {
    ok: boolean;
    error?: string;
    result: { issues: { rule: string; element: string }[] };
  };
  assert.ok(said.ok, said.error);
  const missing = said.result.issues.filter((i) => i.rule === 'font/missing').map((i) => i.element);
  assert.deepEqual(missing, [`t${families.length}`]);
});
