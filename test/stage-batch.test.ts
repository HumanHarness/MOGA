// While the preview plays, a run of many component elements is drawn into one canvas in their place, and every element
// is its own node again once it stops (runtime/batch.ts, docs/decisions/studio.md#batched-shapes). Driven as the
// Studio drives the stage page: host messages, a live load. Needs Chromium, so it runs in local `pnpm check`.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { tmpProject } from './helpers.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const dir = tmpProject('sample');
fs.cpSync(path.join(REPO, 'packages/m3e/m3e-shape'), path.join(dir, 'components/m3e-shape'), { recursive: true });
// 40 shapes in a grid, each turning and growing in, then one with an icon (only its SVG can draw it)
const shape = (i: number, icon = '') => ({
  id: `s${i}`,
  type: 'component',
  end: 4,
  props: {
    tag: 'm3e-shape',
    x: 60 + (i % 8) * 110,
    y: 80 + Math.floor(i / 8) * 110,
    w: 90,
    h: 90,
    attrs: { from: 'circle', to: 'cookie-6', width: 90, height: 90, color: '#3355ff', ...(icon ? { icon } : {}) },
    'attr:morph': 1,
  },
  anim: [
    { prop: 'scale', from: 0.4, to: 1, at: 0, ease: { linear: 3 } },
    { prop: 'attr:rotation', from: 0, to: 90, at: 0, ease: { linear: 3 } },
  ],
});
const grid = Array.from({ length: 40 }, (_, i) => shape(i));
for (const [name, elements] of [
  ['grid', grid],
  ['with-icon', [...grid.slice(0, 20), shape(20, 'star'), ...grid.slice(21)]],
] as const)
  fs.writeFileSync(
    path.join(dir, 'compositions', `${name}.json`),
    JSON.stringify({ version: 2, meta: { width: 960, height: 640, fps: 30, duration: 4, background: '#ffffff' }, elements }),
  );

const server = await listen(createStageHandler(createContext(dir).project), 0);
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
after(async () => {
  await browser.close();
  server.close();
});

async function open(composition: string) {
  const page = await browser.newPage({ viewport: { width: 960, height: 640 } });
  await page.addInitScript(() => {
    const w = window as any;
    w.answers = [];
    w.nsh = { postMessage: (s: string) => w.answers.push(JSON.parse(s)) };
  });
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html`);
  await page.waitForFunction(() => (window as any).answers.some((a: any) => a.type === 'hello'));
  await page.evaluate((c) => postMessage(JSON.stringify({ type: 'load', composition: c, seq: 1 }), '*'), composition);
  await page.waitForFunction(() => (window as any).answers.some((a: any) => a.type === 'loaded' || a.type === 'error'), null, { timeout: 60_000 });
  const send = (m: object) => page.evaluate((s) => postMessage(s, '*'), JSON.stringify(m));
  /** canvases showing, and shape nodes in the page */
  const look = () =>
    page.evaluate(() => ({
      canvases: [...document.querySelectorAll<HTMLCanvasElement>('canvas.batch')].filter((c) => c.style.display !== 'none').length,
      nodes: document.querySelectorAll('m3e-shape').length,
    }));
  return { page, send, look };
}

test('playing draws the shapes into one canvas; paused, each is its node again', async () => {
  const { page, send, look } = await open('grid');
  assert.deepEqual(await look(), { canvases: 0, nodes: 40 }, 'paused: nodes');
  await send({ type: 'play', t: 0 });
  await page.waitForFunction(() => (window as any).MOGA.tally.frames > 5);
  assert.deepEqual(await look(), { canvases: 1, nodes: 0 }, 'playing: one canvas');
  const drawn = await page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('canvas.batch')!;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
    return n;
  });
  assert.ok(drawn > 10_000, `the canvas shows the shapes (${drawn} pixels)`);
  await send({ type: 'pause' });
  await page.waitForFunction(() => (window as any).answers.some((a: any) => a.type === 'paused'));
  assert.deepEqual(await look(), { canvases: 0, nodes: 40 }, 'paused again: nodes');
  await page.close();
});

test('a run with an element only its node can draw, or a followed one, stays nodes while playing', async () => {
  const icon = await open('with-icon');
  await icon.send({ type: 'play', t: 0 });
  await icon.page.waitForFunction(() => (window as any).MOGA.tally.frames > 5);
  assert.deepEqual(await icon.look(), { canvases: 0, nodes: 40 }, 'an icon: nodes');
  await icon.page.close();

  const followed = await open('grid');
  await followed.send({ type: 'follow', picks: [{ scene: '', layer: 's3' }] });
  await followed.send({ type: 'play', t: 0 });
  await followed.page.waitForFunction(() => (window as any).MOGA.tally.frames > 5);
  assert.deepEqual(await followed.look(), { canvases: 0, nodes: 40 }, 'followed: nodes');
  await followed.page.close();
});
