// Whether an adjustment element grades in WebKit (the Mac's preview, Safari: an SVG filter with the LUT fitted,
// runtime/adjust.ts filterPass) as the export grades (Chromium: the WebGL pass). A grid of flat swatches across hues and
// lightness is drawn under an adjustment element with each LUT given, on the stage in both browsers at 1x, and the
// centre of each swatch compared in CIELAB ΔE76: mean and 95th percentile, and the same for the LUT left out entirely
// (how the Mac's preview drew it before the fit).
//   node scripts/grade-parity.ts <lut.cube>… [--out out/grade-parity.json]
// CHROMIUM: a Chromium of another Playwright version than this repo's.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { chromium, webkit, type Browser } from 'playwright';
import { createContext } from '../ops/context.ts';
import { registry } from '../ops/registry.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { tmpProject } from '../test/helpers.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1]! : d;
};
const out = path.resolve(REPO, arg('--out', 'out/grade-parity.json'));
const luts = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--out');
if (!luts.length) throw new Error('name one or more .cube files');

const W = 960,
  H = 540,
  COLS = 24,
  ROWS = 12;
const cw = W / COLS,
  ch = H / ROWS;
// hue across, lightness and saturation down (the last two rows greys)
const hex = (v: number) =>
  Math.round(Math.max(0, Math.min(1, v)) * 255)
    .toString(16)
    .padStart(2, '0');
function swatch(col: number, row: number): string {
  if (row >= ROWS - 2) {
    const v = (col + (row - (ROWS - 2)) * COLS) / (2 * COLS - 1);
    return `#${hex(v)}${hex(v)}${hex(v)}`;
  }
  const h = col / COLS,
    l = 0.12 + (0.76 * row) / (ROWS - 3),
    s = row % 2 ? 0.55 : 0.95;
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`;
}

const ctx = createContext(tmpProject());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const elements = [];
for (let r = 0; r < ROWS; r++)
  for (let c = 0; c < COLS; c++)
    elements.push({
      id: `s${r}-${c}`,
      type: 'shape',
      props: { x: c * cw + cw / 2, y: r * ch + ch / 2, w: cw, h: ch, fill: swatch(c, r), radius: 0 },
      allow: { crowded: 'a grid of swatches' },
    });
const names: string[] = [];
for (const lut of luts) {
  const name = path.basename(lut, '.cube').replace(/[^\w-]/g, '-');
  const copy = path.join(ctx.project.dir, `${name}.cube`);
  fs.copyFileSync(lut, copy);
  for (const [suffix, mix] of [
    ['', 1],
    ['-none', 0],
  ] as const) {
    await run('put_composition', {
      name: name + suffix,
      composition: { version: 2, meta: { title: name, width: W, height: H, fps: 30, duration: 1, background: '#808080' }, elements },
    });
    await run('add_adjustment', { composition: name + suffix, at: elements.length, lut: copy, lutMix: mix });
  }
  names.push(name);
}
const srv = await listen(createStageHandler(ctx.project), 0);
const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/runtime/stage.html`;

async function centres(b: Browser, composition: string): Promise<number[][]> {
  const page = await (await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })).newPage();
  await page.addInitScript(() => {
    const w = window as any;
    w.answers = [];
    w.nsh = { postMessage: (s: string) => w.answers.push(JSON.parse(s)) };
  });
  await page.goto(url);
  await page.waitForFunction(() => (window as any).answers.some((a: any) => a.type === 'hello'));
  await page.evaluate((c) => postMessage(JSON.stringify({ type: 'load', composition: c, seq: 1 }), '*'), composition);
  await page.waitForFunction(() => (window as any).answers.some((a: any) => a.type === 'loaded' || a.type === 'error'), null, { timeout: 120000 });
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'frame', t: 0.5 }), '*'));
  await page.waitForTimeout(800);
  const { width, data } = PNG.sync.read(await page.screenshot());
  await page.context().close();
  const got: number[][] = [];
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const x = Math.round(c * cw + cw / 2),
        y = Math.round(r * ch + ch / 2),
        i = (y * width + x) * 4;
      got.push([data[i]! / 255, data[i + 1]! / 255, data[i + 2]! / 255]);
    }
  return got;
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
function lab([r, g, b]: number[]): number[] {
  const [R, G, B] = [r!, g!, b!].map(toLinear) as [number, number, number];
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047),
    y = f(0.2126 * R + 0.7152 * G + 0.0722 * B),
    z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const dE = (a: number[][], b: number[][]) => {
  const d = a.map((p, i) => Math.hypot(...lab(p).map((v, k) => v - lab(b[i]!)[k]!))).sort((x, y) => x - y);
  return { mean: +(d.reduce((s, v) => s + v, 0) / d.length).toFixed(1), p95: +d[Math.floor(d.length * 0.95)]!.toFixed(1) };
};

const wk = await webkit.launch(),
  cr = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const rows = [];
for (const name of names) {
  const exported = await centres(cr, name);
  const fitted = await centres(wk, name);
  const noLut = await centres(wk, `${name}-none`);
  rows.push({ lut: name, fitted: dE(fitted, exported), 'no LUT': dE(noLut, exported) });
}
await wk.close();
await cr.close();
srv.close();
fs.writeFileSync(out, JSON.stringify(rows, null, 2));
console.table(
  rows.map((r) => ({
    lut: r.lut,
    'fitted ΔE mean': r.fitted.mean,
    'fitted ΔE p95': r.fitted.p95,
    'no LUT ΔE mean': r['no LUT'].mean,
    'no LUT ΔE p95': r['no LUT'].p95,
  })),
);
