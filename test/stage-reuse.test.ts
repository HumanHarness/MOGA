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
import { bakeSegmentKeyer, bakeVariant } from '../core/bake-key.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { frame as previewFrame } from '../studio/features/preview-view.ts';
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

test('a resized preview reads the new bake size and keeps the frame on screen', async (t) => {
  await step(t, () => page.goto(stage));
  await load(t, 'centred');
  const before = await frame(t, 0);
  const { c, theme } = await step(t, () => page.evaluate(() => ({ c: window.MOGA.compiled, theme: window.MOGA.theme })));
  const half = bakeSegmentKeyer(c, theme, 'full', 0.5)(0);
  const full = bakeSegmentKeyer(c, theme, 'full', 1)(0);
  await step(t, async () => {
    await page.route('**/baked/index.json', (r) => r.fulfill({ json: { version: 3, segments: [full, half] } }));
    await page.route('**/footage?**', (r) => r.fulfill({ status: 404 }));
    try {
      const old = await page.locator('[data-own] span').elementHandle();
      const index = page.waitForResponse('**/baked/index.json');
      const requested = page.waitForRequest((r) => new URL(r.url()).pathname.endsWith('/footage'));
      // the Studio hands the keys bake_status worked out (runtime/baked.ts); here, the half-size second's
      await page.evaluate((keys) => window.MOGA.refreshBake(keys), { variant: bakeVariant(theme, 'full', 0.5, 1, ''), seconds: { 0: half } });
      await page.evaluate(() => postMessage(JSON.stringify({ type: 'view', x: 0, y: 0, width: innerWidth, height: innerHeight, bakeScale: 0.5 }), '*'));
      await (await index).finished();
      await page.evaluate(() => window.MOGA.scrub(0));
      assert.equal(new URL((await requested).url()).searchParams.get('src'), `out/baked/${half}.mp4`);
      assert.ok(await old?.evaluate((el) => el.isConnected));
      assert.equal(diff(before, PNG.sync.read(await page.screenshot())), 0);
    } finally {
      await page.unroute('**/baked/index.json');
      await page.unroute('**/footage?**');
    }
  });
});

test('a panel release keeps the same framing whether the viewport or its view message resizes first', async (t) => {
  await step(t, async () => {
    // Hold the resize notification for the whole test. The browser can paint before either it or the next view message arrives.
    await page.addInitScript(() => {
      if (location.search !== '?delayed-resize') return;
      const hold = (event: Event) => event.stopImmediatePropagation();
      addEventListener('resize', hold, true);
      visualViewport?.addEventListener('resize', hold, true);
    });
    await page.goto(stage + '?delayed-resize');
  });
  await load(t, 'centred');
  await step(t, async () => {
    const original = page.viewportSize()!;
    const resize = (width: number) => page.setViewportSize({ width, height: 480 });
    const tell = (width: number) =>
      page.evaluate(
        (w) => postMessage(JSON.stringify({ type: 'view', x: -w / 4, y: -w / 8, width: w * 2, height: (w * 9) / 8, viewportWidth: w }), '*'),
        width,
      );
    const bounds = () =>
      page.evaluate(
        () =>
          new Promise<number[]>((read) =>
            requestAnimationFrame(() => {
              const r = document.getElementById('stage')!.getBoundingClientRect();
              read([r.x, r.y, r.width]);
            }),
          ),
      );
    try {
      await resize(640);
      await tell(640);
      assert.deepEqual(await bounds(), [-160, -80, 1280]);
      await resize(400);
      assert.deepEqual(await bounds(), [-100, -50, 800]);
      await tell(400);
      assert.deepEqual(await bounds(), [-100, -50, 800]);
      await tell(640);
      assert.deepEqual(await bounds(), [-100, -50, 800]);
      await resize(640);
      assert.deepEqual(await bounds(), [-160, -80, 1280]);
    } finally {
      await page.setViewportSize(original);
    }
  });
});

test('a zoomed stage follows both dimensions of its mask even before resize is delivered', async (t) => {
  await step(t, () => page.goto(stage));
  await load(t, 'centred');
  await step(t, async () => {
    const film = { width: 1920, height: 1080 };
    const original = page.viewportSize()!;
    await page.evaluate(() => {
      const hold = (e: Event) => e.stopImmediatePropagation();
      addEventListener('resize', hold, true);
      visualViewport?.addEventListener('resize', hold, true);
    });
    try {
      for (const camera of [
        { zoom: 2.25, centre: { x: 0.42, y: 0.62 } },
        { zoom: 8, centre: { x: 0, y: 1 } },
      ]) {
        await page.evaluate((v) => postMessage(JSON.stringify({ type: 'view', camera: v }), '*'), { ...camera, aspect: film.width / film.height });
        for (const [width, height] of [
          [960, 360],
          [447, 480],
          [880, 210],
          [447, 480],
        ] as const) {
          const f = previewFrame({ width, height }, film, camera);
          await page.setViewportSize({ width: f.mask.width, height: f.mask.height });
          const rect = await page.locator('#stage').boundingBox();
          assert.ok(rect);
          for (const key of ['x', 'y', 'width', 'height'] as const)
            assert.ok(Math.abs(rect[key] - f.image[key]) < 1.1, `${width}×${height} at ${camera.zoom}×: ${key} ${rect[key]} vs ${f.image[key]}`);
        }
      }
    } finally {
      await page.setViewportSize(original);
    }
  });
});
test('a queued region query measures the requested frame and leaves the playhead picture in place', async (t) => {
  fs.writeFileSync(
    path.join(dir, 'compositions/query.json'),
    JSON.stringify({
      version: 2,
      meta: { width: 320, height: 180, fps: 30 },
      elements: [
        { id: 'first', type: 'shape', start: 0, end: 1, props: { x: 160, y: 90, w: 120, h: 80, fill: '#dd3333' } },
        { id: 'second', type: 'shape', start: 1, end: 2, props: { x: 160, y: 90, w: 120, h: 80, fill: '#3366dd' } },
      ],
    }),
  );
  await step(t, () => page.goto(stage));
  await load(t, 'query');
  const ask = (msg: object, want: string) =>
    step(t, () =>
      page.evaluate(
        ({ msg, want }) =>
          new Promise<{ layers?: string[] }>((resolve) => {
            Object.assign(window, {
              nsh: {
                postMessage(data: string) {
                  const reply = JSON.parse(data);
                  if (reply.type === want) resolve(reply);
                },
              },
            });
            postMessage(JSON.stringify(msg), '*');
          }),
        { msg, want },
      ),
    );
  await ask({ type: 'frame', t: 1.5 }, 'shown');
  const before = PNG.sync.read(await page.screenshot());
  const hit = await ask({ type: 'hit', t: 0.5, region: { x: 0, y: 0, w: 320, h: 180 } }, 'hit');
  assert.deepEqual(hit.layers, ['first']);
  assert.equal(diff(before, PNG.sync.read(await page.screenshot())), 0);
  const current = await ask({ type: 'hit', region: { x: 0, y: 0, w: 320, h: 180 } }, 'hit');
  assert.deepEqual(current.layers, ['second']);
});
