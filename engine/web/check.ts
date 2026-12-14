// Draws frames with the engine's Wasm build in Chromium over WebGPU, reads each back from the GPU and compares it with
// the native build's PNG of the same display list: one crate, two targets, the same pixels. Then plays the list for a few seconds and says how
// many frames a second the tab showed.
//
//   node engine/web/check.ts --out <dir that engine/compare.ts or frames.ts + moga-gpu wrote> --frames 0,60 [--play 5]
//   node engine/web/check.ts --source stdlib.tsx --out <dir> --frames 0,45 [--play 5] [--page]
//     a source in engine/fixture/source, compiled and sampled in Wasm, against <dir>/gpu from
//     `moga-gpu --source engine/fixture/source/stdlib.tsx --out <dir>/gpu`; the faces its text needs are written to <dir>/fonts
//     (give native the same with --faces <dir>/fonts/faces.json --no-device-fonts)
//   The engine runs in its worker (runtime/engine-worker.ts), drawing to an OffscreenCanvas; --page runs it on the page.
//   --bench <n> draws n frames back to back with no clock and reports the most frames a second the tab can draw.
//   --browser-rgb takes clips' frames as the browser converts them to RGB, not as the engine does from their planes.
//   --min-psnr <dB> fails (exit 1) when any frame is further from native than that, or a page error came up (CI).
//   --reference <png> also holds the native and the web frame to a reference made elsewhere (one frame: a colour
//     managed conversion, engine/fixture/colour), under the same --min-psnr.
//   --gpu draws on the machine's own GPU (add --headed where headless Chromium has none) instead of SwiftShader.
//
// Headless Chromium on a machine with no GPU draws WebGPU with SwiftShader (on the CPU): pixels are meaningful there,
// speed is not.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import { sourceFiles } from '../../ops/engine-preview.ts';
import { writeFaces } from '../fonts.ts';
import { serve } from './serve.ts';

const { values } = parseArgs({
  options: {
    out: { type: 'string', default: 'engine/out' },
    frames: { type: 'string' },
    play: { type: 'string', default: '0' },
    port: { type: 'string', default: '5190' },
    headed: { type: 'boolean' },
    gpu: { type: 'boolean' },
    source: { type: 'string' },
    page: { type: 'boolean' },
    'min-psnr': { type: 'string' },
    'browser-rgb': { type: 'boolean' },
    bench: { type: 'string' },
    opfs: { type: 'string' },
    reference: { type: 'string' },
  },
});
const out = path.resolve(values.out!);
// --source may be a path: its folder is served as the sources (and its media/ as /media/)
const sources = values.source?.includes('/') ? path.dirname(path.resolve(values.source)) : undefined;
if (sources) values.source = path.basename(values.source!);
// the faces every character of the source and the files it imports needs (a face's slices are kept only when its text
// uses them, so the entry alone would leave out what its components write)
if (values.source) {
  const root = sources ?? path.join(import.meta.dirname, '..', 'fixture', 'source');
  const { files } = sourceFiles(path.join(root, values.source));
  // the project's own fonts (fonts/fonts.css beside the source), as the Studio hands them to the engine worker
  const own = path.join(root, 'fonts', 'fonts.css');
  writeFaces(path.join(out, 'fonts'), Object.values(files).join(''), fs.existsSync(own) ? [own] : []);
}
const server = await serve(Number(values.port), out, { sources });
const browser = await chromium.launch({
  headless: !values.headed,
  // --gpu: the machine's own GPU (with --headed where a headless browser has none); else SwiftShader, on the CPU
  args: values.gpu
    ? ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist']
    : ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
  });
  const logs: string[] = [];
  page.on('console', (m) => logs.push(m.text()));
  page.on('pageerror', (e) => logs.push(String(e)));
  const rows = [];
  for (const n of (values.frames ?? '0').split(',').map(Number)) {
    const query =
      (values.source ? `source=${values.source}&frame=${n}` : `frame=${n}`) +
      (values.page ? '&page' : '') +
      (values['browser-rgb'] ? '&browser-rgb' : '') +
      (values.opfs ? `&opfs=${values.opfs}` : '');
    await page.goto(`http://localhost:${values.port}/?${query}`);
    await page.waitForFunction(() => (window as any).moga, null, {
      timeout: 120_000,
    });
    const { pixels, ...state } = await page.evaluate(() => (window as any).moga);
    if (state.error) throw new Error(`frame ${n}: ${state.error}\n${logs.join('\n')}`);
    const native = PNG.sync.read(fs.readFileSync(path.join(out, 'gpu', `${String(n).padStart(5, '0')}.png`)));
    const shot = new PNG({ width: native.width, height: native.height });
    Buffer.from(pixels, 'base64').copy(shot.data);
    fs.mkdirSync(path.join(out, 'web'), { recursive: true });
    fs.writeFileSync(path.join(out, 'web', `${String(n).padStart(5, '0')}.png`), PNG.sync.write(shot));
    const [psnr, offShare, worst] = compare(shot.data, native.data);
    const reference = values.reference ? PNG.sync.read(fs.readFileSync(values.reference)).data : null;
    rows.push({
      frame: n,
      psnr,
      offShare,
      worst,
      ...(reference && { nativeToReference: compare(native.data, reference)[0], webToReference: compare(shot.data, reference)[0] }),
      ...state,
    });
  }
  let play = null;
  if (Number(values.play) > 0) {
    await page.goto(`http://localhost:${values.port}/?${values.source ? `source=${values.source}&` : ''}play${values.page ? '&page' : ''}`);
    await page.waitForTimeout(Number(values.play) * 1000);
    play = await page.evaluate(() => (window as any).moga);
  }
  let bench = null;
  if (values.source && Number(values.bench) > 0) {
    await page.goto(`http://localhost:${values.port}/?source=${values.source}&bench=${values.bench}${values.page ? '&page' : ''}`);
    await page.waitForFunction(() => (window as any).moga, null, { timeout: 600_000 });
    bench = await page.evaluate(() => (window as any).moga);
  }
  const adapter = await page.evaluate(async () => {
    const a = await (navigator as any).gpu?.requestAdapter();
    // GPUAdapterInfo's fields are getters on its prototype, which evaluate does not carry over
    const i = a?.info;
    return i ? { vendor: i.vendor, architecture: i.architecture, description: i.description } : null;
  });
  if (logs.length) console.error(logs.slice(0, 20).join('\n'));
  console.log(
    JSON.stringify(
      {
        adapter: adapter && {
          vendor: adapter.vendor,
          architecture: adapter.architecture,
          description: adapter.description,
        },
        frames: rows,
        play,
        bench,
      },
      null,
      2,
    ),
  );
  const floor = values['min-psnr'] === undefined ? null : Number(values['min-psnr']);
  const under = (p: number | string | undefined) => p !== undefined && p !== 'identical' && Number(p) < floor!;
  const low = floor === null ? [] : rows.filter((r) => under(r.psnr) || under(r.nativeToReference) || under(r.webToReference));
  if (low.length) {
    console.error(`frames under ${floor} dB: ${low.map((r) => `${r.frame} (${r.psnr})`).join(', ')}`);
    process.exitCode = 1;
  }
} finally {
  await browser.close();
  server.close();
}

/** PSNR in dB over RGB (or 'identical'), the share of pixels 12 or more off in a channel, and the most any is off. */
function compare(a: Uint8Array, b: Uint8Array): [number | 'identical', number, number] {
  let se = 0,
    off = 0,
    worst = 0;
  for (let i = 0; i < a.length; i += 4) {
    let w = 0;
    for (let k = 0; k < 3; k++) {
      const d = a[i + k]! - b[i + k]!;
      se += d * d;
      w = Math.max(w, Math.abs(d));
    }
    worst = Math.max(worst, w);
    if (w >= 12) off++;
  }
  const mse = se / ((a.length / 4) * 3);
  return [mse ? +(10 * Math.log10((255 * 255) / mse)).toFixed(2) : 'identical', +(off / (a.length / 4)).toFixed(5), worst];
}
