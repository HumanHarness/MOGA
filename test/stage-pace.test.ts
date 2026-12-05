// Playing on the stage page when its frames take longer than the clock allows (runtime/pace.ts): every frame is drawn,
// in order, and the host hears that playing stalls instead; and what the stage keeps of each frame (runtime/frame-cache.ts)
// never outlives an edit. Driven as the Studio drives the stage page; needs Chromium, so it runs in local `pnpm check`.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { chromium, type Page } from 'playwright';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
const server = await listen(createStageHandler(ctx.project), 0);
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const tokens = ctx.project.tokens();
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  server.close();
});

/** A card crossing the frame, `x` its start, and many more under it to make each frame cost something. */
const doc = (x: number) => ({
  version: 1,
  meta: { width: 320, height: 180, fps: 60, theme: 'light', background: '#ffffff' },
  scenes: [
    {
      id: 'a',
      start: 0,
      end: 2,
      layers: [
        ...Array.from({ length: 60 }, (_, i) => ({
          id: `dot${i}`,
          type: 'rect',
          props: { x: (i * 37) % 320, y: (i * 23) % 180, w: 30, h: 30, fill: '#8888ff', blur: 2 },
          anim: [{ prop: 'rotate', at: 0, dur: 2, from: 0, to: 360 }],
        })),
        { id: 'card', type: 'rect', props: { x, y: 90, w: 80, h: 60, fill: '#ff4444' }, anim: [{ prop: 'x', at: 0, dur: 2, from: x, to: x + 200 }] },
      ],
    },
  ],
});
type Answer = [number, { type: string; seq?: number; t?: number; on?: boolean }];

async function stage() {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  await page.addInitScript(() => {
    const w = window as any;
    w.answers = [];
    w.nsh = { postMessage: (s: string) => w.answers.push([performance.now(), JSON.parse(s)]) };
  });
  await page.goto(`${base}/runtime/stage.html`);
  await page.waitForFunction(() => (window as any).answers.some((a: Answer) => a[1].type === 'hello'));
  return page;
}
async function load(page: Page, d: object, seq: number) {
  await page.evaluate(({ d, seq, tokens }) => postMessage(JSON.stringify({ type: 'load', composition: 'c', theme: 'light', seq, doc: d, tokens }), '*'), {
    d,
    seq,
    tokens,
  });
  await page.waitForFunction((seq) => (window as any).answers.some((a: Answer) => a[1].seq === seq && a[1].type === 'loaded'), seq, { timeout: 20000 });
}

test('a stage too slow for the clock plays every frame in order, and says it buffers instead', async () => {
  const page = await stage();
  await load(page, doc(40), 1);
  const cdp = await page.context().newCDPSession(page);
  // far slower than any machine: no frame comes in time
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 });
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'play', t: 0 }), '*'));
  await page.waitForFunction(() => (window as any).answers.some((a: Answer) => a[1].type === 'time' && a[1].t! >= 0.5), null, { timeout: 60000 });
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'pause' }), '*'));
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const answers = await page.evaluate(() => (window as any).answers.map((a: Answer) => a[1]) as Answer[1][]);
  const frames = answers.filter((a) => a.type === 'time').map((a) => Math.round(a.t! * 60));
  assert.ok(frames.length >= 30, `played ${frames.length} frames`);
  assert.deepEqual(
    frames,
    frames.map((_, i) => frames[0]! + i),
    'one frame after another, none skipped',
  );
  assert.ok(
    answers.some((a) => a.type === 'buffering' && a.on === true),
    'the host heard it buffer',
  );
  await page.close();
});

test('an edit draws the edited frame, not one kept from before it', async () => {
  const page = await stage();
  await load(page, doc(40), 1);
  // played through, so frames around the playhead are kept and worked out ahead
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'play', t: 0 }), '*'));
  await page.waitForFunction(() => (window as any).answers.some((a: Answer) => a[1].type === 'time' && a[1].t! >= 1), null, { timeout: 20000 });
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'frame', t: 1 }), '*'));
  await load(page, doc(10), 2);
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'frame', t: 1 }), '*'));
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const shown = PNG.sync.read(await page.screenshot());
  // a stage that only ever saw the edited film
  const fresh = await stage();
  await load(fresh, doc(10), 1);
  await fresh.evaluate(() => postMessage(JSON.stringify({ type: 'frame', t: 1 }), '*'));
  await fresh.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const want = PNG.sync.read(await fresh.screenshot());
  assert.equal(pixelmatch(shown.data, want.data, null, shown.width, shown.height, { threshold: 0 }), 0);
  await page.close();
  await fresh.close();
});
