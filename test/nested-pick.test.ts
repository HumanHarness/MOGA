// Picking on the preview finds only what is drawn at the time shown: a nested composition whose element still spans the
// frame but whose own picture has ended (no loop or hold) is not under the pointer, so a click lands on the shot that
// shows beneath it; nearby and the element list's outlines agree (runtime/host.ts `pick`, `near`, `drawn`). Needs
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
const write = (name: string, doc: unknown) => fs.writeFileSync(path.join(ctx.project.dir, 'compositions', `${name}.json`), JSON.stringify(doc));
// a 2 s shot with an opaque ground
const shot = (fill: string) => ({
  version: 2,
  meta: { width: 400, height: 300, fps: 30, duration: 2, background: fill },
  elements: [{ id: 'mark', type: 'shape', props: { x: 200, y: 150, w: 100, h: 100, fill: '#222' } }],
});
write('first', shot('#f88'));
write('second', shot('#88f'));
write('third', shot('#8f8'));
// shots in the same place, each element spanning the whole 8 s, as nests that took the outer length left them: the
// first plays 0–2 s on top, the second from 4 s (start) under it
write('reel', {
  version: 2,
  meta: { width: 400, height: 300, fps: 30, duration: 8, background: '#fff' },
  elements: [
    { id: 'shot-b', type: 'composition', props: { composition: 'second', x: 200, y: 150, start: 4 } },
    { id: 'shot-a', type: 'composition', props: { composition: 'first', x: 200, y: 150 } },
  ],
});
// the one on top loops, the one under it ends at 2 s
write('looped', {
  version: 2,
  meta: { width: 400, height: 300, fps: 30, duration: 8, background: '#fff' },
  elements: [
    { id: 'under', type: 'composition', props: { composition: 'second', x: 200, y: 150 } },
    { id: 'over', type: 'composition', props: { composition: 'third', x: 200, y: 150, loop: true } },
  ],
});
const server = await listen(createStageHandler(ctx.project), 0);
const browser = await chromium.launch();
after(async () => {
  await browser.close();
  server.close();
});

async function stage(composition: string) {
  const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
  // the host answers through window.nsh in the app: keep every answer
  await page.addInitScript(() => {
    const got: any[] = ((window as any).__got = []);
    (window as any).nsh = { postMessage: (s: string) => got.push(JSON.parse(s)) };
  });
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html`);
  const ask = async (m: Record<string, unknown>, answer = m.type as string) => {
    const n = await page.evaluate(() => (window as any).__got.length);
    await page.evaluate((s) => postMessage(s, '*'), JSON.stringify(m));
    await page.waitForFunction(([n, a]) => (window as any).__got.slice(n as number).some((x: any) => x.type === a), [n, answer] as const);
    return page.evaluate(([n, a]) => (window as any).__got.slice(n as number).find((x: any) => x.type === a), [n, answer] as const);
  };
  await ask({ type: 'load', composition }, 'loaded');
  const at = async (t: number) => {
    await page.evaluate((s) => postMessage(s, '*'), JSON.stringify({ type: 'frame', t }));
    await page.waitForTimeout(100);
    const pick = await ask({ type: 'pick', x: 200, y: 150 });
    const drawn = await ask({ type: 'drawn' });
    const near = await ask({ type: 'near', layers: [] });
    return {
      picked: pick.layers.map((l: { layer: string }) => l.layer) as string[],
      drawn: drawn.drawn.map((d: { element: string }) => d.element) as string[],
      near: near.near.map((d: { element: string }) => d.element) as string[],
    };
  };
  return { page, at };
}

test('a click picks the nested composition shown at the time, not one whose picture has ended', async () => {
  const { page, at } = await stage('reel');
  // 1 s: the first shot plays over the second (held on its first frame until 4 s)
  assert.deepEqual((await at(1)).picked, ['shot-a', 'shot-b']);
  // 5 s: the first ended at 2 s; the second plays and is the one picked, the only one drawn and nearby
  const five = await at(5);
  assert.deepEqual(five.picked, ['shot-b']);
  assert.ok(!five.drawn.includes('shot-a'), `ended shot not drawn: ${five.drawn}`);
  assert.ok(five.drawn.includes('shot-b'));
  assert.ok(!five.near.includes('shot-a'), `ended shot not nearby: ${five.near}`);
  // 7 s: both have ended: nothing is under the pointer
  assert.deepEqual((await at(7)).picked, []);
  await page.close();
});

test('a looped nested composition stays pickable past its own length, one that ended does not', async () => {
  const { page, at } = await stage('looped');
  assert.deepEqual((await at(5)).picked, ['over']);
  await page.close();
});
