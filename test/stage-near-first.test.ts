// The preview loads what is on screen around the playhead first (runtime/progressive.ts): its frame is drawn before
// the fonts the rest of the film needs are in, and those come after. Every frame still looks as a render draws it: a
// jump far away and back, and an edit that brings new words, show what a stage that waited for everything shows.
// Driven as the Studio drives the stage page (load, frame); needs Chromium, so it runs in local `pnpm check`.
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

/** Words near the start, and far from it others only a Chinese face draws (fonts the first frame does not need). */
const doc = (near: string, far: string) => ({
  version: 1,
  meta: { width: 320, height: 180, fps: 30, theme: 'light', background: '#ffffff' },
  scenes: [
    { id: 'a', start: 0, end: 3, layers: [{ id: 'hi', type: 'text', props: { text: near, x: 160, y: 90, fontSize: 40, color: '#000000' } }] },
    { id: 'gap', start: 3, end: 9, layers: [] },
    { id: 'b', start: 9, end: 12, layers: [{ id: 'far', type: 'text', props: { text: far, x: 160, y: 90, fontSize: 40, color: '#000000' } }] },
  ],
});
type Answer = [number, { type: string; seq?: number; message?: string }];

/** The stage page as the Studio's preview has it, the files of its Chinese glyphs held back `slow` ms each. */
async function preview(slow = 0) {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  if (slow) await page.route(/noto-sans-sc-\d+-\d+-normal\.woff2$/, async (r) => (await new Promise((d) => setTimeout(d, slow)), r.continue()));
  await page.addInitScript(() => {
    const w = window as any;
    w.answers = [];
    w.nsh = { postMessage: (s: string) => w.answers.push([performance.now(), JSON.parse(s)]) };
  });
  await page.goto(`${base}/runtime/stage.html`);
  await page.waitForFunction(() => (window as any).answers.some((a: Answer) => a[1].type === 'hello'));
  return page;
}
/** Loads a document at time t as the preview does; resolves once the stage answers, with whether all of it was in then. */
async function load(page: Page, d: object, t: number, seq: number) {
  await page.evaluate(
    ({ d, t, seq, tokens }) => {
      postMessage(JSON.stringify({ type: 'frame', t }), '*');
      postMessage(JSON.stringify({ type: 'load', composition: 'c', theme: 'light', seq, doc: d, tokens }), '*');
    },
    { d, t, seq, tokens },
  );
  const h = await page.waitForFunction(
    (seq) => {
      const w = window as any;
      const a = w.answers.find((a: Answer) => a[1].seq === seq && (a[1].type === 'loaded' || a[1].type === 'error'));
      return a && { type: a[1].type, message: a[1].message, complete: w.MOGA.complete() };
    },
    seq,
    { timeout: 20000 },
  );
  const a = (await h.jsonValue()) as { type: string; message?: string; complete: boolean };
  assert.equal(a.type, 'loaded', a.message);
  return a.complete;
}
const complete = (page: Page) => page.waitForFunction(() => (window as any).MOGA.complete(), null, { timeout: 20000 });
/** The preview's playhead jumped to t, once its page has drawn it. */
async function jump(page: Page, t: number) {
  await page.evaluate((t) => postMessage(JSON.stringify({ type: 'frame', t }), '*'), t);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return PNG.sync.read(await page.screenshot());
}
/** Frame t as a render draws it: a stage that loads everything and waits for the frame. */
async function rendered(d: object, t: number) {
  const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
  await page.goto(`${base}/runtime/stage.html`);
  await page.evaluate(
    async ({ d, t, tokens }) => {
      const w = window as any;
      await w.ready;
      await w.MOGA.load(d, tokens);
      await w.renderFrame(t);
    },
    { d, t, tokens },
  );
  const png = PNG.sync.read(await page.screenshot());
  await page.close();
  return png;
}
const differs = (a: PNG, b: PNG) => pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: 0 });

test('the frame at the playhead is drawn before the rest of the film’s fonts are in', async () => {
  const page = await preview(1500);
  const d = doc('Hello', '遠くの字幕');
  assert.equal(await load(page, d, 1, 1), false, 'answered while the far words’ fonts were still coming');
  const first = await jump(page, 1);
  await complete(page);
  // nothing it shows was still to come (a page whose fonts are held back lays its words out a few pixels apart from
  // one whose are not, so it is held against itself; the tests below hold the preview against a render)
  assert.equal(differs(first, await jump(page, 1)), 0, 'the first frame is already the whole frame');
  await page.close();
});

test('a jump far away and back shows the right frames', async () => {
  const page = await preview();
  const d = doc('Hello', '遠くの字幕');
  await load(page, d, 1, 1);
  await complete(page);
  assert.equal(differs(await jump(page, 10), await rendered(d, 10)), 0, 'far away');
  assert.equal(differs(await jump(page, 1), await rendered(d, 1)), 0, 'and back');
  await page.close();
});

test('an edit with new words draws them as a fresh stage does', async () => {
  const page = await preview();
  await load(page, doc('Hello', '遠くの字幕'), 1, 1);
  await complete(page);
  await jump(page, 10);
  // new characters near and far: glyphs never asked for before
  const edited = doc('Bonjour', '新しい編集');
  await load(page, edited, 10, 2);
  await complete(page);
  assert.equal(differs(await jump(page, 10), await rendered(edited, 10)), 0, 'the edited far words');
  assert.equal(differs(await jump(page, 1), await rendered(edited, 1)), 0, 'the edited near words');
  await page.close();
});
