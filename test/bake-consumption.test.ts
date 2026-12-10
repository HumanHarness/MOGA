// Render the same mixed-media film through the published segment, a missing segment and a different detail.
// Sample the actual canvas and the stage screenshot: fetching a segment alone does not prove it drew a frame.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium, webkit } from 'playwright';
import { PNG } from 'pngjs';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { tmpProject } from './helpers.ts';
import { test } from './slow-test.ts';

test('a paused, playing or scrubbed preview draws the exact segment frame or the current live detail', async (t) => {
  process.env.MOGA_CAPTURE = 'off';
  const ctx = createContext(tmpProject());
  const dir = ctx.project.dir;
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=blue:s=64x40:r=4:d=3', '-c:v', 'libx264', path.join(dir, 'media/blue.mp4')]);
  fs.writeFileSync(
    path.join(dir, 'media/lime.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="40"><rect width="64" height="40" fill="lime"/></svg>',
  );
  const composition = 'mixed';
  const detail = '<script>window.seek=t=>{document.body.style.background=MOGA_CODE.previewScale===0.5?(Math.round(t*4)%2?"red":"yellow"):"cyan"}</script>';
  await registry.run(
    'put_composition',
    {
      name: composition,
      composition: {
        version: 2,
        meta: { width: 128, height: 80, fps: 4, duration: 3, background: '#000000' },
        elements: [
          { id: 'clip', type: 'video', props: { src: '/media/blue.mp4', x: 32, y: 20, w: 64, h: 40 } },
          { id: 'image', type: 'image', props: { src: '/media/lime.svg', x: 96, y: 20, w: 64, h: 40 } },
          { id: 'caption', type: 'text', props: { text: 'A', color: '#ffffff', fontSize: 24, x: 32, y: 60 } },
          { id: 'detail', type: 'code', props: { html: detail, x: 96, y: 60, w: 64, h: 40 } },
        ],
      },
    },
    ctx,
  );
  const bake = { composition, seconds: [0, 2], scale: 0.5, previewScale: 0.5 };
  const server = await listen(createStageHandler(ctx.project), 0);
  const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const browser = await (process.platform === 'darwin' ? webkit : chromium).launch();
  t.after(async () => {
    await browser.close();
    server.close();
    await ctx.renderer.close();
  });
  const result = (await registry.run('bake', bake, ctx)) as { baked: number };
  assert.equal(result.baked, 2);
  assert.deepEqual(await registry.run('bake_status', bake, ctx), { seconds: 3, baked: [0, 2] });
  const page = await browser.newPage({ viewport: { width: 128, height: 80 } });
  await page.goto(base + '/runtime/stage.html');
  const { doc, tokens } = await (await fetch(base + '/api/stage?composition=mixed')).json();
  const load = (previewScale: number) =>
    page.evaluate(
      async ({ doc, tokens, previewScale }) => {
        window.MOGA.setBakeScale(0.5);
        await window.MOGA.load(doc, tokens, { live: true, previewScale, at: 0 });
      },
      { doc, tokens, previewScale },
    );
  await load(0.5);
  // Each timestamp has a known colour; a previously drawn frame is never accepted for another timestamp.
  const seek = (at: number) => page.evaluate((at) => window.MOGA.scrub(at), at);
  const hit = async (at: number) => {
    await seek(at);
    await page.waitForFunction(
      (odd) => {
        const cv = document.querySelector<HTMLCanvasElement>('canvas.baked');
        if (!cv || cv.style.display === 'none' || cv.width !== 64 || cv.height !== 40) return false;
        const ctx = cv.getContext('2d')!;
        const rgb = (x: number, y: number) => ctx.getImageData(x, y, 1, 1).data;
        const b = rgb(16, 10),
          g = rgb(48, 10),
          code = rgb(48, 30);
        const text = ctx.getImageData(0, 20, 32, 20).data;
        return (
          b[2]! > 170 &&
          b[0]! < 80 &&
          g[1]! > 170 &&
          g[0]! < 80 &&
          code[0]! > 170 &&
          code[2]! < 80 &&
          (odd ? code[1]! < 80 : code[1]! > 170) &&
          text.some((v, i) => i % 4 === 0 && v > 140)
        );
      },
      Boolean(Math.round(at * 4) % 2),
      { timeout: 6000 },
    );
  };
  const live = async (at: number, cyan = false) => {
    await seek(at);
    assert.equal(await page.locator('canvas.baked:visible').count(), 0);
    const until = Date.now() + 4000;
    let pixel;
    do {
      const p = PNG.sync.read(await page.screenshot()).data;
      const i = 4 * (60 * 128 + 96);
      pixel = p.subarray(i, i + 3);
      if (cyan ? pixel[0]! < 70 && pixel[1]! > 170 && pixel[2]! > 170 : pixel[0]! > 170 && pixel[1]! < 70) return;
    } while (Date.now() < until);
    assert.fail(`live pixel ${pixel}`);
  };
  await hit(0.75);
  await hit(0.5);
  await hit(0.5);
  await hit(2.25);
  // Cross back to an exact composite while the decoder for second zero is closed.
  assert.ok(
    await page.evaluate(() => {
      window.MOGA.scrub(0.5);
      return document.querySelector<HTMLCanvasElement>('canvas.baked')?.style.display === '';
    }),
  );
  await hit(0.5);
  await live(1.25);
  await hit(0);
  await page.evaluate(() => window.MOGA.play(0));
  await page.waitForFunction(() => document.querySelector<HTMLCanvasElement>('canvas.baked')?.style.display === '');
  const paused = await page.evaluate(() => window.MOGA.pause());
  await hit(paused);
  // A delayed old index arrives after the detail switch. It cannot resurrect the previous canvas.
  let release!: () => void;
  const held = new Promise<void>((ok) => (release = ok));
  await page.route(
    '**/baked/index.json',
    async (r) => {
      await held;
      await r.continue();
    },
    { times: 1 },
  );
  const requested = page.waitForRequest('**/baked/index.json');
  await page.evaluate(() => {
    void window.MOGA.refreshBake();
  });
  await requested;
  await load(0.25);
  release();
  await live(2.25, true);
  await load(0.5);
  await hit(2.25);

  // Publication can race a missing byte range. Report the failed file and its later real decode to the Studio.
  const { keys } = (await registry.run('bake_status', { ...bake, keys: true }, ctx)) as { keys: Record<number, string> };
  await page.evaluate(() =>
    document.getElementById('stage')!.addEventListener('moga:baked', (e) => {
      const { key, ok } = (e as CustomEvent).detail;
      document.documentElement.dataset.decodeReport = JSON.stringify([key, ok]);
    }),
  );
  const reported = (ok: boolean) =>
    page.waitForFunction((report) => document.documentElement.dataset.decodeReport === report, JSON.stringify([keys[2], ok]), { timeout: 6000 });
  for (const [at, missing] of [
    [2.5, { status: 404 }],
    [2.75, { status: 206, body: Buffer.alloc(1) }],
  ] as const) {
    await hit(0.5);
    await live(1.25); // Close the decoder while retaining the already displayed composites.
    await page.route(
      (r) => r.searchParams.get('src') === 'out/baked/' + keys[2] + '.mp4' && r.searchParams.has('bytes'),
      (r) => r.fulfill(missing),
      { times: 1 },
    );
    // Request a previously unseen sample. A failed read invalidates other resident samples of this second too.
    await seek(at);
    await reported(false);
    await live(2.25);
    // A publication can restore the same file name. Stay on this frame while the index is confirmed again.
    await page.evaluate(() => window.MOGA.refreshBake());
    await reported(true);
    await hit(2.25);
  }
  // Evict the segment beneath a stationary playhead, refresh, then rebake and notify it again.
  const files = fs.readdirSync(path.join(dir, 'out/baked')).filter((f) => f.endsWith('.mp4'));
  for (const f of files) fs.unlinkSync(path.join(dir, 'out/baked', f));
  await registry.run('bake_status', bake, ctx);
  await page.evaluate(() => window.MOGA.refreshBake());
  await page.waitForFunction(() => document.querySelector<HTMLCanvasElement>('canvas.baked')?.style.display === 'none');
  await registry.run('bake', { ...bake, seconds: [2] }, ctx);
  await page.evaluate(() => window.MOGA.refreshBake());
  await page.waitForFunction(() => document.querySelector<HTMLCanvasElement>('canvas.baked')?.style.display === '');
});
