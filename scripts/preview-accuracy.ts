// Preview vs render (unfinished: written, never run): the Studio's stage (composited layers, reached by scrubbing)
// against a flat page that draws each frame alone, as renders do since #487, every half second of the sample's main
// film. Prints how many frames differ by more than 1 % and 0.1 % of their pixels, and the worst; keeps both pictures
// of each frame over 1 % in out/preview-accuracy/. The next step was the same scrub latency with the preview flat.
//   node scripts/preview-accuracy.ts <chromium|webkit>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, webkit, devices, type Page } from 'playwright';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';

const engine = process.argv[2] ?? 'chromium';
const outDir = path.resolve(import.meta.dirname, '../out/preview-accuracy');
fs.mkdirSync(outDir, { recursive: true });
const REPO = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-'));
fs.cpSync(path.join(REPO, 'examples/sample'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const ctx = createContext(dir);
const server = await listen(createStageHandler(ctx.project), 0);
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const browser = engine === 'webkit' ? await webkit.launch() : await chromium.launch();
const opts = engine === 'webkit' ? { ...devices['iPad Pro 11 landscape'], viewport: { width: 960, height: 540 } } : { viewport: { width: 960, height: 540 } };

async function stage(flat: boolean) {
  const page = await browser.newPage(opts);
  await page.addInitScript(() => {
    const w = window as any;
    w.answers = [];
    w.nsh = { postMessage: (s: string) => w.answers.push([performance.now(), JSON.parse(s)]) };
  });
  await page.goto(`${base}/runtime/stage.html`);
  await page.waitForFunction(() => (window as any).answers.some((a: any) => a[1].type === 'hello'), null, { timeout: 60000 });
  await page.evaluate((flat) => postMessage(JSON.stringify({ type: 'load', composition: 'moga-promo', seq: 1, ...(flat ? { flat: true } : {}) }), '*'), flat);
  await page.waitForFunction(() => (window as any).answers.some((a: any) => a[1].seq === 1 && a[1].type === 'loaded'), null, { timeout: 60000 });
  await page.waitForFunction(() => !(window as any).MOGA.complete || (window as any).MOGA.complete(), null, { timeout: 60000 });
  await page.evaluate(() => document.fonts.ready);
  return page;
}
const settle = (p: Page) => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50)))));
const TIMES = Array.from({ length: 94 * 2 }, (_, i) => i / 2 + 0.25);
const preview = await stage(false);
const render = await stage(true);
const total = await preview.evaluate(() => (window as any).TOTAL as number);
const out: { t: number; diff: number }[] = [];
// the preview scrubbed through the film, as a person drags; the render page draws each frame on its own (renderFrame)
for (const t of TIMES.filter((t) => t < total)) {
  await preview.evaluate((t) => (window as any).MOGA.scrub(t), t);
  await settle(preview);
  await render.evaluate((t) => (window as any).renderFrame(t), t);
  await settle(render);
  const a = PNG.sync.read(await preview.screenshot());
  const b = PNG.sync.read(await render.screenshot());
  const diff = pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: 0.1 });
  out.push({ t, diff: diff / (a.width * a.height) });
  if (diff / (a.width * a.height) > 0.01) {
    fs.writeFileSync(path.join(outDir, `${engine}-${t}-preview.png`), PNG.sync.write(a));
    fs.writeFileSync(path.join(outDir, `${engine}-${t}-render.png`), PNG.sync.write(b));
  }
}
const bad = out.filter((o) => o.diff > 0.01);
console.log(
  JSON.stringify({
    engine,
    frames: out.length,
    over1pct: bad.length,
    over0_1pct: out.filter((o) => o.diff > 0.001).length,
    worst: out
      .sort((x, y) => y.diff - x.diff)
      .slice(0, 8)
      .map((o) => `${o.t}s:${(o.diff * 100).toFixed(1)}%`),
  }),
);
await browser.close();
server.close();
await ctx.renderer.close();
