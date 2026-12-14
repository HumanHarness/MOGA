// moga-media's check in the browser: for each still of a clip at a frame rate, the frame the engine worker's driver
// decodes (runtime/engine-media.ts: mediabunny and WebCodecs) beside the still ffmpeg's fps filter makes (what
// `moga still` and renders paint). The frame must look most like its own still, not one beside it, or the driver shows
// the wrong frame. --shuffle reads the stills in a scrambled order from one engine, so seeking is checked as well as
// playing forward. Prints a JSON summary; exits 1 on a wrong frame (engine/src/bin/moga-media.rs is the native one).
//
//   node engine/web/media-check.ts <clip> [--fps 30] [--stills 30] [--shuffle] [--page] [--gpu --headed]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import { serve } from './serve.ts';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    fps: { type: 'string', default: '30' },
    stills: { type: 'string', default: '30' },
    shuffle: { type: 'boolean' },
    page: { type: 'boolean' },
    gpu: { type: 'boolean' },
    headed: { type: 'boolean' },
    port: { type: 'string', default: '5191' },
  },
});
const clip = positionals[0];
if (!clip) throw new Error('media-check.ts <clip> [--fps 30] [--stills 30] [--shuffle]');
const fps = Number(values.fps),
  count = Number(values.stills);

// the clip's size as shown (turned), as ffmpeg's stills are
const probe = JSON.parse(
  spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:stream_side_data=rotation', '-of', 'json', clip], {
    encoding: 'utf8',
  }).stdout,
).streams[0];
const turned = Math.abs(Math.round((probe.side_data_list?.find((d: { rotation?: number }) => d.rotation !== undefined)?.rotation ?? 0) / 90)) % 2 === 1;
const [w, h] = turned ? [probe.height, probe.width] : [probe.width, probe.height];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-media-check-'));
fs.mkdirSync(path.join(dir, 'media'));
fs.mkdirSync(path.join(dir, 'stills'));
fs.mkdirSync(path.join(dir, 'fonts'));
fs.writeFileSync(path.join(dir, 'fonts', 'faces.json'), '[]');
const name = path.basename(clip);
fs.copyFileSync(clip, path.join(dir, 'media', name));
// the reference: ffmpeg's fps filter, still k at k / fps seconds, as renders take them
const made = spawnSync('ffmpeg', [
  '-loglevel',
  'error',
  '-y',
  '-i',
  clip,
  '-vf',
  `fps=${fps}`,
  '-frames:v',
  String(count + 1),
  '-pix_fmt',
  'rgb24',
  path.join(dir, 'stills', '%05d.png'),
]);
if (made.status !== 0) throw new Error(`ffmpeg: ${made.stderr}`);
const stills = fs
  .readdirSync(path.join(dir, 'stills'))
  .sort()
  .map((f) => PNG.sync.read(fs.readFileSync(path.join(dir, 'stills', f))));
fs.writeFileSync(
  path.join(dir, 'clip.tsx'),
  `export default (<Composition id="clip" width={${w}} height={${h}} fps={${fps}} duration={${(stills.length / fps).toFixed(6)}} background="#000000"><Video id="v" src="media/${name}" x={${w / 2}} y={${h / 2}} w={${w}} h={${h}} /></Composition>);\n`,
);

const psnr = (a: Buffer, b: Uint8Array) => {
  let se = 0;
  for (let i = 0, j = 0; i < b.length; i += 4, j += 4) for (let k = 0; k < 3; k++) se += (a[i + k]! - b[j + k]!) ** 2;
  const mse = se / ((b.length / 4) * 3);
  return mse ? 10 * Math.log10((255 * 255) / mse) : 99;
};

// a fixed scramble, so a failure comes back the same
let seed = 7;
const order = [...Array(Math.min(count, stills.length)).keys()];
if (values.shuffle)
  for (let i = order.length - 1; i > 0; i--) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const j = seed % (i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }

const server = await serve(Number(values.port), dir, { sources: dir });
const browser = await chromium.launch({
  headless: !values.headed,
  args: values.gpu
    ? ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist']
    : ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist'],
});
let wrong = 0;
const rows: { still: number; psnr: number; looksLike: number }[] = [];
try {
  const page = await browser.newPage();
  const logs: string[] = [];
  page.on('console', (m) => logs.push(m.text()));
  page.on('pageerror', (e) => logs.push(String(e)));
  await page.goto(`http://localhost:${values.port}/?source=clip.tsx&hold${values.page ? '&page' : ''}`);
  await page.waitForFunction(() => (window as any).moga, null, { timeout: 120_000 });
  const state = await page.evaluate(() => (window as any).moga);
  if (!state.ready) throw new Error(`the page did not load the clip: ${JSON.stringify(state)}\n${logs.join('\n')}`);
  for (const k of order) {
    const px = Buffer.from(await page.evaluate((f) => (window as any).mogaRead(f), k), 'base64');
    // a clip this browser cannot decode is said, not shown as wrong frames
    const unplayable = await page.evaluate(() => (window as any).mogaUnplayable as { src: string; error: string }[]);
    if (unplayable.length) throw new Error(`the clip does not play here: ${unplayable.map((u) => u.error).join('; ')}`);
    // the stills around it: the frame must look most like its own
    let best = k,
      bestDb = -1;
    for (const c of [k - 1, k, k + 1]) {
      if (c < 0 || c >= stills.length) continue;
      const db = psnr(px, stills[c]!.data);
      if (db > bestDb) [best, bestDb] = [c, db];
    }
    const own = psnr(px, stills[k]!.data);
    if (best !== k) wrong++;
    rows.push({ still: k, psnr: +own.toFixed(2), looksLike: best });
  }
  if (logs.length) console.error(logs.slice(0, 20).join('\n'));
} finally {
  await browser.close();
  server.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
const dbs = rows.map((r) => r.psnr).sort((a, b) => a - b);
// the shape moga-media prints, so engine/media-check.ts reads both
console.log(
  JSON.stringify(
    {
      backend: values.page ? 'web (page)' : 'web (worker)',
      clip,
      size: [w, h],
      fps,
      order: values.shuffle ? 'shuffled' : 'forward',
      stills: rows.length,
      wrong: rows.filter((r) => r.looksLike !== r.still),
      worstPsnr: dbs[0] ?? null,
      medianPsnr: dbs[dbs.length >> 1] ?? null,
    },
    null,
    2,
  ),
);
if (wrong) process.exit(1);
