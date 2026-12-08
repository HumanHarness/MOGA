// A shape's kind drawn for real (needs Chromium; local `pnpm check`): a star fills its middle and leaves its box's
// corners empty, and switching it to an ellipse or a box changes what is drawn (runtime/runtime.ts, core/shapes.ts).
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
const write = (props: Record<string, unknown>) =>
  fs.writeFileSync(
    path.join(ctx.project.dir, 'compositions', 'shapes.json'),
    JSON.stringify({
      version: 2,
      meta: { width: 400, height: 400, fps: 30, duration: 1, background: '#ffffff' },
      elements: [{ id: 'mark', type: 'shape', props: { x: 200, y: 200, w: 300, h: 300, fill: '#000000', ...props } }],
    }),
  );
const server = await listen(createStageHandler(ctx.project), 0);
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  server.close();
});

async function look(props: Record<string, unknown>) {
  write(props);
  const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
  await page.addInitScript(() => {
    const got: any[] = ((window as any).__got = []);
    (window as any).nsh = { postMessage: (s: string) => got.push(JSON.parse(s)) };
  });
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html`);
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'load', composition: 'shapes' }), '*'));
  await page.waitForFunction(() => (window as any).__got.some((x: any) => x.type === 'loaded'));
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'frame', t: 0.2 }), '*'));
  await page.waitForTimeout(300);
  const png = PNG.sync.read(await page.screenshot());
  await page.close();
  // dark at a point of the 400 × 400 frame
  return (x: number, y: number) => png.data[(png.width * Math.round((y * png.height) / 400) + Math.round((x * png.width) / 400)) * 4]! < 128;
}

test("a shape's kind draws its outline in its box", { timeout: 120000 }, async () => {
  const box = await look({});
  assert.ok(box(200, 200) && box(60, 60), 'a box fills its corners');
  const star = await look({ kind: 'star', sides: 5, inner: 0.4 });
  assert.ok(star(200, 200), 'a star fills its middle');
  assert.ok(star(200, 60), 'and its top point');
  assert.ok(!star(60, 60) && !star(340, 340), 'not its box corners');
  assert.ok(!star(200, 330), 'nor the notch between its two lower points');
  const ellipse = await look({ kind: 'ellipse' });
  assert.ok(ellipse(200, 200) && ellipse(200, 60) && !ellipse(65, 65), 'an ellipse fills its middle, not its corners');
  const tri = await look({ kind: 'polygon', sides: 3 });
  assert.ok(tri(200, 60) && !tri(60, 120) && !tri(340, 120), 'a triangle points up');
});
