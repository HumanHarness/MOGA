// An element shown alone draws without the grades of the adjustment elements its solo leaves out, as an After Effects
// solo turns off the adjustment layers not soloed; shown with them again, or with the adjustment element soloed too, it
// is graded (runtime/host.ts applySolo, window.MOGA.ungrade). Needs Chromium, so it runs in local `pnpm check`.
import { after } from 'node:test';
import { test } from './slow-test.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { tmpProject } from './helpers.ts';

const ctx = createContext(tmpProject());
fs.writeFileSync(
  path.join(ctx.project.dir, 'compositions', 'graded.json'),
  JSON.stringify({
    version: 2,
    meta: { width: 400, height: 300, fps: 30, duration: 2, background: '#ffffff' },
    elements: [
      { id: 'glasses', type: 'shape', props: { x: 200, y: 150, w: 160, h: 120, fill: '#3ddc84' } },
      // greys everything under it
      { id: 'grey', type: 'adjustment', props: { saturation: 0 } },
    ],
  }),
);
const server = await listen(createStageHandler(ctx.project), 0);
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  server.close();
});

test('an element shown alone shows its own colours; with the grade soloed too, or nothing soloed, it is graded', { timeout: 120000 }, async () => {
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  await page.addInitScript(() => {
    const got: any[] = ((window as any).__got = []);
    (window as any).nsh = { postMessage: (s: string) => got.push(JSON.parse(s)) };
  });
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html`);
  const send = (m: Record<string, unknown>) => page.evaluate((s) => postMessage(s, '*'), JSON.stringify(m));
  await send({ type: 'load', composition: 'graded' });
  await page.waitForFunction(() => (window as any).__got.some((x: any) => x.type === 'loaded'));
  await send({ type: 'frame', t: 0.5 });
  const centre = async () => {
    await page.waitForTimeout(400);
    const png = PNG.sync.read(await page.screenshot());
    const i = (png.width * Math.round(png.height / 2) + Math.round(png.width / 2)) * 4;
    const [r, g, b] = [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!];
    return { r, g, b, grey: Math.max(r, g, b) - Math.min(r, g, b) < 12 };
  };
  assert.equal((await centre()).grey, true, 'graded: the green is grey');
  await send({ type: 'solo', layers: ['glasses'] });
  const alone = await centre();
  assert.equal(alone.grey, false, 'alone: its own green');
  assert.ok(alone.g > alone.r + 80 && alone.g > alone.b + 40, `alone: green, got rgb(${alone.r}, ${alone.g}, ${alone.b})`);
  await send({ type: 'solo', layers: ['glasses', 'grey'] });
  assert.equal((await centre()).grey, true, 'the grade soloed with it: graded');
  await send({ type: 'solo', layers: [], hidden: ['grey'] });
  assert.equal((await centre()).grey, false, 'the grade hidden: its own green');
  await send({ type: 'solo', layers: [] });
  assert.equal((await centre()).grey, true, 'nothing soloed: graded again');
});
