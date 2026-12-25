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

/** A project from MOGA 0.x with a component of its own, whose colour name and list change after a second: the box is
 * drawn in the colour the text names, from the left as wide as the list's last number. */
const own = {
  'moga.json': JSON.stringify({ name: 'Own', lang: 'en' }),
  'components/own-state/component.js': `export default class extends HTMLElement {
  renderAt(t, props) {
    this.style.cssText = 'display:block;height:100%;width:' + props.parts.at(-1) + '%;background:' + props.state;
  }
}
`,
  'components/own-state/schema.json': JSON.stringify({ properties: { state: { type: 'string', default: 'white' }, parts: { type: 'array', default: [] } } }),
  'compositions/own.json': JSON.stringify({
    version: 2,
    meta: { width: 640, height: 360, fps: 30, duration: 2, background: '#000000' },
    elements: [
      {
        id: 'own',
        type: 'component',
        start: 0,
        end: 2,
        props: { tag: 'own-state', x: 320, y: 180, w: 640, h: 360, attrs: { state: 'red', parts: [1, 100] } },
        anim: [
          { prop: 'attr:state', from: 'red', to: 'blue', at: '30f', dur: 0.1 },
          { prop: 'attr:parts', from: [1, 100], to: [2, 50], at: '30f', dur: 0.1 },
        ],
      },
    ],
  }),
};

test("a component whose text and list change over time is a page that shows each frame's, and nothing is baked", { timeout: 180_000 }, async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  // the project as the tab keeps it, written while no MOGA runs here
  await page.goto(new URL('version.json', base).href);
  await page.evaluate(async (files) => {
    localStorage.setItem('wrote', '1');
    for (const [rel, text] of Object.entries(files)) {
      let d = await navigator.storage.getDirectory();
      const parts = ['moga', 'project', ...rel.split('/')];
      for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
      const w = await (await d.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
      await w.write(text);
      await w.close();
    }
  }, own);
  await page.goto(base);
  const read = await standIn(page);
  assert.ok(read.ok, read.error);
  assert.deepEqual(read.result.compositions, ['compositions/own.tsx']);
  // the later frame first, then back: each as wide and in the colour of its own time
  const seen = await page.evaluate(async () => {
    const at = async (t: number) => {
      const r = await (globalThis as unknown as { op: (n: string, i: unknown) => Promise<Answer> }).op('look', { composition: 'own', t });
      if (!r.ok) throw new Error(r.error);
      const pic = await createImageBitmap(await (await fetch('/files/' + r.result.file.replace(/^out\//, ''))).blob());
      const g = new OffscreenCanvas(pic.width, pic.height).getContext('2d')!;
      g.drawImage(pic, 0, 0);
      return [0.25, 0.75].map((x) =>
        Array.from(g.getImageData(Math.round(x * pic.width), pic.height >> 2, 1, 1).data.slice(0, 3), (v) => (v > 128 ? 1 : 0)).join(''),
      );
    };
    return { late: await at(1.5), early: await at(0.5) };
  });
  assert.deepEqual(seen, { late: ['001', '000'], early: ['100', '100'] });
  await context.close();
});
