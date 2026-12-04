// A picked element's outline frames what is drawn, not only where the element is: a bar that grows by its clip, and a
// change of shape between frames (a transition of its own), are followed too (runtime/host.ts `follow`). Needs
// Chromium, so it runs in local `pnpm check`, not on GitHub.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
fs.writeFileSync(
  path.join(ctx.project.dir, 'compositions', 'bars.json'),
  JSON.stringify({
    version: 1,
    meta: { width: 400, height: 300, fps: 30, theme: 'light' },
    scenes: [
      {
        id: 'one',
        start: 0,
        end: 2,
        layers: [
          // a background filling the frame: a region drawn on part of the frame never takes it
          { id: 'ground', type: 'shape', props: { x: 200, y: 150, w: 400, h: 300, fill: '#eee' } },
          // a 200 px bar whose clip opens from its foot: 40 px of it shows at 0 s, all of it from 1 s
          {
            id: 'bar',
            type: 'shape',
            props: { x: 100, y: 150, w: 40, h: 200, fill: '#88f', clipX: 100, clipY: 230, clipW: 40, clipH: 40 },
            anim: [
              { prop: 'clipY', at: 0, dur: 1, to: 150, ease: 'linear' },
              { prop: 'clipH', at: 0, dur: 1, to: 200, ease: 'linear' },
            ],
          },
          { id: 'plain', type: 'shape', props: { x: 300, y: 150, w: 60, h: 60, fill: '#f88' } },
          // two that overlap: listed first but nearer (z), so drawn over the one listed after it
          { id: 'near', type: 'shape', props: { x: 300, y: 260, w: 40, h: 30, fill: '#8f8', z: 2 } },
          { id: 'far', type: 'shape', props: { x: 320, y: 260, w: 40, h: 30, fill: '#ff8' } },
        ],
      },
    ],
  }),
);
const server = await listen(createStageHandler(ctx.project), 0);
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  server.close();
});

type Boxes = { layer: string; box: { x: number; y: number; w: number; h: number } }[];

test('a picked element is outlined as drawn, and followed as it changes shape', async () => {
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  // the host answers through window.nsh in the app: keep every answer
  await page.addInitScript(() => {
    const got: any[] = ((window as any).__got = []);
    (window as any).nsh = { postMessage: (s: string) => got.push(JSON.parse(s)) };
  });
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html`);
  const send = (m: unknown) => page.evaluate((s) => postMessage(s, '*'), JSON.stringify(m));
  await send({ type: 'load', composition: 'bars' });
  await page.waitForFunction(() => (window as any).__got.some((m: any) => m.type === 'loaded'));
  const last = async () => {
    const all = await page.evaluate(() => (window as any).__got.filter((m: any) => m.type === 'boxes'));
    return all.at(-1).boxes as Boxes;
  };
  const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1.5, `${what}: ${a} ≈ ${b}`);

  await send({ type: 'frame', t: 0 });
  await send({
    type: 'follow',
    picks: [
      { scene: 'one', layer: 'bar' },
      { scene: 'one', layer: 'plain' },
    ],
  });
  await page.waitForTimeout(200);
  let [bar, plain] = await last();
  // at 0 s only the foot of the bar shows: 40 px of its 200
  near(bar!.box.y, 210, 'clipped top');
  near(bar!.box.h, 40, 'clipped height');
  near(plain!.box.w, 60, 'a plain shape keeps its box');

  // scrubbed to 1 s, the whole bar
  await send({ type: 'frame', t: 1 });
  await page.waitForFunction(() => (window as any).__got.filter((m: any) => m.type === 'boxes').at(-1).boxes[0].box.h > 190);
  [bar] = await last();
  near(bar!.box.y, 50, 'whole bar top');
  near(bar!.box.h, 200, 'whole bar height');

  // the frame held, the element changes shape on its own (a hover state, a transition): the outline follows it
  await page.evaluate(() => {
    const e = document.querySelector<HTMLElement>('[data-layer="plain"]')!;
    e.style.transform += ' scale(2)';
  });
  await page.waitForFunction(() => (window as any).__got.filter((m: any) => m.type === 'boxes').at(-1).boxes[1].box.w > 100, null, {
    timeout: 2000,
  });
  [, plain] = await last();
  near(plain!.box.w, 120, 'scaled width');
  near(plain!.box.x, 240, 'scaled from its centre');

  // a pick at a point answers with the drawn box too
  await send({ type: 'frame', t: 0 });
  await page.waitForTimeout(100);
  await send({ type: 'pick', x: 100, y: 230 });
  await page.waitForFunction(() => (window as any).__got.some((m: any) => m.type === 'pick'));
  const pick = await page.evaluate(() => (window as any).__got.find((m: any) => m.type === 'pick'));
  assert.equal(pick.layers[0].layer, 'bar');
  near(pick.layers[0].box.h, 40, 'picked as drawn');

  // the boxes come back to front, as the stage stacks the elements, whatever order they were picked in, so the
  // Studio draws the nearer element's box and name over the farther one's
  await send({
    type: 'follow',
    picks: [
      { scene: 'one', layer: 'near' },
      { scene: 'one', layer: 'far' },
    ],
  });
  await page.waitForFunction(() => (window as any).__got.filter((m: any) => m.type === 'boxes').at(-1).boxes.length === 2);
  assert.deepEqual(
    (await last()).map((b) => b.layer),
    ['far', 'near'],
  );
  await send({ type: 'hit', t: 0, region: { x: 270, y: 240, w: 80, h: 40 } });
  await page.waitForFunction(() => (window as any).__got.some((m: any) => m.type === 'hit'));
  const hit = await page.evaluate(() => (window as any).__got.find((m: any) => m.type === 'hit'));
  assert.deepEqual(Object.keys(hit.boxes), ['far', 'near']);

  // what a region touches counts, but not the ground that covers all of it: a box over half of the pair takes both
  const ask = async (m: object) => {
    await page.evaluate(() => ((window as any).__got.length = 0));
    await send({ type: 'hit', t: 0, ...m });
    await page.waitForFunction(() => (window as any).__got.some((m: any) => m.type === 'hit'));
    return (await page.evaluate(() => (window as any).__got.find((m: any) => m.type === 'hit'))).layers as string[];
  };
  assert.deepEqual((await ask({ region: { x: 270, y: 240, w: 40, h: 40 } })).sort(), ['far', 'near']);
  // a box around the whole frame takes everything, the ground too
  assert.deepEqual((await ask({ region: { x: 0, y: 0, w: 400, h: 300 } })).sort(), ['bar', 'far', 'near', 'plain', 'ground'].sort());
  // a lasso over the plain square and the near one, leaving the far one out though it is inside the lasso's box
  const lasso = [
    [260, 110],
    [340, 110],
    [340, 230],
    [295, 240],
    [295, 285],
    [270, 285],
  ];
  assert.deepEqual((await ask({ region: { x: 260, y: 110, w: 80, h: 175 }, path: lasso })).sort(), ['near', 'plain']);
  // a box begun on the plain square that takes in only part of it leaves it, and the ground, alone: it picks the pair
  const begun = [
    [300, 150],
    [345, 150],
    [345, 280],
    [300, 280],
  ];
  assert.deepEqual((await ask({ region: { x: 300, y: 150, w: 45, h: 130 }, path: begun })).sort(), ['far', 'near']);
  // a layer's tab shows one element alone (solo): what is hidden around it is not picked
  await send({ type: 'solo', layers: ['plain'] });
  assert.deepEqual(await ask({ region: { x: 0, y: 0, w: 400, h: 300 } }), ['plain']);
  await send({ type: 'solo', layers: [] });
  await page.close();
});
