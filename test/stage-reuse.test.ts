// A load on a stage that shows the composition already (every edit in the preview) keeps the project components it
// built: the same element paints the new document, as a new one would (runtime/runtime.ts "spare"). Driven as the bench
// drives the stage page: load, then a frame at a time. Needs Chromium, so it runs in local `pnpm check`.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { chromium } from 'playwright';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { tmpProject } from './helpers.ts';

const dir = tmpProject('product-ui');
// a component that styles its own element once, when it first draws (as most do: <pill-headline> centres its words so)
fs.mkdirSync(path.join(dir, 'components/host-style'), { recursive: true });
fs.writeFileSync(
  path.join(dir, 'components/host-style/schema.json'),
  JSON.stringify({ title: 'Host style', description: 'A word centred by its own element', properties: { word: { type: 'string', default: 'centred' } } }),
);
fs.writeFileSync(
  path.join(dir, 'components/host-style/component.ts'),
  `export default class HostStyle extends HTMLElement {
  word?: HTMLSpanElement;
  renderAt(_t: number, p: { word: string }) {
    if (!this.word) {
      this.style.cssText = 'display:flex;align-items:center;justify-content:center;width:100%;height:100%;font:600 80px sans-serif';
      this.word = document.createElement('span');
      this.append(this.word);
    }
    this.word.textContent = p.word;
  }
}
`,
);
fs.writeFileSync(
  path.join(dir, 'compositions/centred.json'),
  JSON.stringify({
    version: 2,
    meta: { width: 1920, height: 1080, fps: 30, duration: 2, background: '#ffffff' },
    elements: [{ id: 'word', type: 'component', end: 2, props: { tag: 'host-style', x: 960, y: 540, w: 1920, h: 1080 } }],
  }),
);
const ctx = createContext(dir);
const server = await listen(createStageHandler(ctx.project), 0);
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  server.close();
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const stage = `http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html`;

// The tests share the page, one after another. A test that runs out of time is not stopped by node:test: it went on
// loading and painting while the next one compared its frames, which then differed (#628). So every step on the page
// waits for the one before it, whichever test asked, and a test whose time is up asks for none.
type T = { signal: AbortSignal };
let last: Promise<unknown> = Promise.resolve();
function step<R>(t: T, fn: () => Promise<R>): Promise<R> {
  const run = last
    .catch(() => {})
    .then(() => {
      t.signal.throwIfAborted();
      return fn();
    });
  last = run;
  return run;
}
const load = (t: T, composition = 'showcase') =>
  step(t, async () => {
    await page.evaluate((c) => {
      (window as any).TOTAL = undefined;
      postMessage(JSON.stringify({ type: 'load', composition: c }), '*');
    }, composition);
    await page.waitForFunction(() => typeof (window as any).TOTAL === 'number', null, { timeout: 60_000 });
  });
const frame = (t: T, at: number) =>
  step(t, async () => {
    await page.evaluate((x) => (window as any).renderFrame(x), at);
    return PNG.sync.read(await page.screenshot());
  });
const diff = (a: PNG, b: PNG) => pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: 0 });
// mark the 3D device each nested composition shows, to tell afterwards whether it is the same element
// (those of elements off screen now too, which the stage keeps out of the page: runtime/window-dom.ts)
const mark = (t: T) =>
  step(t, () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[data-own]'), ...[...((globalThis as any).mogaParked ?? [])].flatMap((p: Element) => [p, ...p.querySelectorAll('*')])]
        .filter((e) => e.matches('[data-own]'))
        .forEach((e, k) => ((e as any).__mark = k + 1)),
    ),
  );
const marked = (t: T) =>
  step(t, () => page.evaluate(() => [...document.querySelectorAll('device-3d,[data-own*="device-3d"]')].map((e) => (e as any).__mark ?? 0)));

test('window.TOTAL comes once a load has painted, so the first frame asked for after it is that frame', async (t) => {
  // a new page: its load paints the start while the 3D device's screen picture decodes
  await step(t, () => page.goto(stage));
  await load(t);
  const first = await frame(t, 10);
  assert.equal(diff(first, await frame(t, 10)), 0);
});

test('a load of the same composition keeps its components and paints what a fresh one paints', async (t) => {
  await load(t);
  const fresh = [await frame(t, 3), await frame(t, 10)];
  await mark(t);
  await load(t);
  assert.ok(
    (await marked(t)).every((m) => m > 0),
    'the devices were kept',
  );
  const again = [await frame(t, 3), await frame(t, 10)];
  assert.equal(diff(fresh[0], again[0]), 0, 'the laptop at 3 s');
  assert.equal(diff(fresh[1], again[1]), 0, 'the phone at 10 s');
});

test('a component whose code changed is built again', async (t) => {
  await load(t);
  await mark(t);
  const src = path.join(dir, 'components/device-3d/component.ts');
  fs.appendFileSync(src, "\nconsole.debug('edited');\n");
  await load(t);
  assert.ok(
    (await marked(t)).every((m) => m === 0),
    'new devices',
  );
});

test('a kept component keeps the style it gave its own element: its words stay centred after a load', async (t) => {
  const left = () =>
    step(t, async () => {
      await page.evaluate(() => (window as any).renderFrame(1));
      return page.evaluate(() => document.querySelector('[data-own] span')!.getBoundingClientRect().left);
    });
  await load(t, 'centred');
  const fresh = await left();
  assert.ok(fresh > 100, `centred at first (${fresh})`);
  // a load of the same composition (a theme, a look or an edit) keeps the element
  await load(t, 'centred');
  assert.equal(await left(), fresh);
});
