// <Html> pages on the web (docs/decisions/web.md, section 7a): a composition with a page drawn by the browser itself
// with HTML-in-Canvas (runtime/engine-pages.ts) and handed to the engine worker, beside the golden: the same page in
// the same browser, opened on its own with the same clock shim (engine/src/outside/shim.js), stepped to the frame and
// screenshotted. The fixture's page fills the frame and is opaque, so the engine's frame must be the page's picture.
// Frames are read out of order, so a page that goes back in time (loaded again) is checked as well as one going on.
// --contract reads the page contract's fixture (pages.tsx: parameters, a promise from onFrame, window.seek, a video)
// and checks the pixels engine/tests/outside_cef.rs checks of CEF's frames. Prints a JSON summary; exits 1 when a
// frame is below --min-psnr or a contract check fails.
//
//   node engine/web/pages-check.ts [--source film.tsx] [--frames 0,10,29,45,59,5] [--min-psnr 40] [--page] [--out dir]
//   node engine/web/pages-check.ts --contract
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import { serve } from './serve.ts';

const { values } = parseArgs({
  options: {
    source: { type: 'string', default: 'film.tsx' },
    html: { type: 'string', default: 'page.html' },
    size: { type: 'string', default: '1280x720' },
    fps: { type: 'string', default: '30' },
    duration: { type: 'string', default: '2' },
    frames: { type: 'string', default: '0,10,29,45,59,5' },
    'min-psnr': { type: 'string', default: '40' },
    page: { type: 'boolean' },
    contract: { type: 'boolean' },
    gpu: { type: 'boolean' },
    out: { type: 'string' },
    port: { type: 'string', default: '5192' },
  },
});
if (values.contract) [values.source, values.size, values.frames] = ['pages.tsx', '640x360', '0,30,59,5,15,45'];
const [w, h] = values.size!.split('x').map(Number) as [number, number];
const fps = Number(values.fps);
const frames = values.frames!.split(',').map(Number);

type Px = [number, number, number];
const near = (want: Px) => (got: Px) => got.every((v, i) => Math.abs(v - want[i]!) <= 3);
/** engine/tests/outside_cef.rs `the_page_contract_draws_each_frame_exactly`, point for point. */
const CONTRACT: { frame: number; x: number; y: number; name: string; ok: (p: Px) => boolean }[] = [
  { frame: 0, x: 80, y: 120, name: 'var(--color) at 0 s', ok: near([255, 0, 0]) },
  { frame: 59, x: 80, y: 120, name: 'var(--color) at 1.97 s', ok: (p) => p[2] > 240 && p[0] < 15 },
  { frame: 0, x: 190, y: 90, name: "onFrame's bar at 0 s", ok: near([255, 0, 0]) },
  { frame: 0, x: 210, y: 90, name: "past onFrame's bar at 0 s (40 px)", ok: near([0, 0, 0]) },
  { frame: 59, x: 310, y: 90, name: "onFrame's bar at 1.97 s (158 px)", ok: (p) => p[2] > 240 },
  { frame: 0, x: 330, y: 10, name: "onFrame's promise at frame 0", ok: near([0, 200, 255]) },
  { frame: 30, x: 330, y: 10, name: "onFrame's promise at frame 30", ok: near([120, 200, 135]) },
  { frame: 30, x: 140, y: 230, name: "seek(1.0)'s bar", ok: near([255, 204, 0]) },
  { frame: 30, x: 160, y: 230, name: "past seek(1.0)'s bar (150 px)", ok: near([0, 0, 0]) },
  { frame: 30, x: 2, y: 300, name: 'a rAF loop with seek', ok: near([0, 0, 0]) },
  // clip.webm's grey is its frame number × 4 (limited range), frames 5 on above black
  ...[5, 15, 30, 45, 59].map((n) => ({
    frame: n,
    x: 480,
    y: 270,
    name: `the video at frame ${n}`,
    ok: (p: Px) => Math.abs((p[0] * 219) / 255 / 4 + 4 - n) < 0.3,
  })),
];
const failed: { name: string; got: Px }[] = [];
const sources = path.join(import.meta.dirname, '..', 'fixture', 'outside');
const shim = fs.readFileSync(path.join(import.meta.dirname, '..', 'src', 'outside', 'shim.js'), 'utf8');
// the shim's marker under the page: the viewport is this much taller, as CEF's is
const MARKER = 4;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-pages-check-'));
fs.mkdirSync(path.join(dir, 'fonts'));
fs.writeFileSync(path.join(dir, 'fonts', 'faces.json'), '[]');
const psnr = (a: Uint8Array, b: Uint8Array) => {
  let se = 0;
  for (let i = 0; i < b.length; i += 4) for (let k = 0; k < 3; k++) se += (a[i + k]! - b[i + k]!) ** 2;
  const mse = se / ((b.length / 4) * 3);
  return mse ? 10 * Math.log10((255 * 255) / mse) : 99;
};

const server = await serve(Number(values.port), dir, { sources });
// animations on the main thread only: the shim pauses each at the page's time there, but one the compositor runs
// keeps its own clock in a screenshot (the golden's first frame came out a frame of the spin on)
const browser = await chromium.launch({
  args: [
    '--disable-threaded-animation',
    ...(values.gpu
      ? ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist']
      : ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist']),
  ],
});
const rows: { frame: number; psnr: number }[] = [];
let unplayable: unknown[] = [];
try {
  // the golden: the page on its own, stepped by the shim's clock, as CEF steps it
  const golden = await browser.newPage({ viewport: { width: w, height: h + MARKER } });
  await golden.addInitScript(shim);
  await golden.goto(`http://localhost:${values.port}/source/${values.html}`);
  const goldens = new Map<number, Uint8Array>();
  for (const n of values.contract ? [] : [...new Set(frames)].sort((a, b) => a - b)) {
    const state = {
      t: n / fps,
      duration: Number(values.duration),
      mode: 'export',
      params: {},
      css: { 'moga-width': `${w}px`, 'moga-height': `${h}px` },
      limit: 0,
    };
    await golden.evaluate(([n, fps, state]) => (window as any).__moga.goto(n, fps, state), [n, fps, state] as const);
    // polled from here: the shim holds the page's own requestAnimationFrame and timers, which Playwright's waits use
    for (let i = 0; (await golden.evaluate(() => (window as any).__moga.shown())) !== n + 1; i++) {
      if (i > 1500) throw new Error(`the golden page did not reach frame ${n}`);
      await new Promise((r) => setTimeout(r, 20));
    }
    const png = PNG.sync.read(await golden.screenshot({ clip: { x: 0, y: 0, width: w, height: h } }));
    goldens.set(n, png.data);
    if (values.out) fs.writeFileSync(path.join(values.out, `golden-${n}.png`), PNG.sync.write(png));
  }

  const page = await browser.newPage();
  const logs: string[] = [];
  page.on('console', (m) => logs.push(m.text()));
  page.on('pageerror', (e) => logs.push(String(e)));
  await page.goto(`http://localhost:${values.port}/?source=${values.source}&hold&pages=canvas${values.page ? '&page' : ''}`);
  await page.waitForFunction(() => (window as any).moga, null, { timeout: 120_000 });
  const state = await page.evaluate(() => (window as any).moga);
  if (!state.ready) throw new Error(`the page did not load: ${JSON.stringify(state)}\n${logs.join('\n')}`);
  for (const n of frames) {
    const px = Buffer.from(await page.evaluate((f) => (window as any).mogaRead(f), n), 'base64');
    if (values.contract)
      for (const c of CONTRACT.filter((c) => c.frame === n)) {
        const i = (c.y * w + c.x) * 4;
        const got: Px = [px[i]!, px[i + 1]!, px[i + 2]!];
        if (!c.ok(got)) failed.push({ name: c.name, got });
      }
    else rows.push({ frame: n, psnr: +psnr(px, goldens.get(n)!).toFixed(2) });
    if (values.out) {
      const png = new PNG({ width: w, height: h });
      png.data = px;
      fs.writeFileSync(path.join(values.out, `engine-${n}.png`), PNG.sync.write(png));
    }
  }
  unplayable = await page.evaluate(() => (window as any).mogaUnplayable);
  if (logs.length) console.error(logs.slice(0, 20).join('\n'));
} finally {
  await browser.close();
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
const worst = rows.length ? Math.min(...rows.map((r) => r.psnr)) : null;
const summary = values.contract ? { checks: CONTRACT.length, failed } : { rows, worst };
console.log(JSON.stringify({ where: values.page ? 'page' : 'worker', source: values.source, ...summary, unplayable }, null, 2));
if ((worst !== null && worst < Number(values['min-psnr'])) || failed.length || unplayable.length) process.exit(1);
