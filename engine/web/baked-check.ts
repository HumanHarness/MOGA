// Baked frames in the browser (docs/decisions/web.md rows 10 and 11, #1261): frames baked as the desktop bakes them
// (ops/preview-rgba.ts encodeFrame, MOG2: eight Zstandard bands behind an XXH3-128) are handed to the engine worker
// (the protocol's `baked`) and must come back byte for byte the pixels that were baked, as engine/src/baked.rs gives
// them natively. A frame with one byte flipped must come back as a miss, not as pixels. Frames: ffmpeg's testsrc2 at
// 1920 × 1080 (varied, predicted rows), a flat one (stored as it is), and the engine's own fixture (64 × 40). Prints a
// JSON summary with the time each decode took in the worker; exits 1 on any difference.
//
//   node engine/web/baked-check.ts [--gpu --headed] [--channel chrome]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { encodeFrame } from '../../ops/preview-rgba.ts';
import { serve } from './serve.ts';

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '5198' },
    gpu: { type: 'boolean' },
    headed: { type: 'boolean' },
    channel: { type: 'string' },
  },
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-baked-check-'));
fs.mkdirSync(path.join(dir, 'baked'));
fs.mkdirSync(path.join(dir, 'fonts'));
fs.writeFileSync(path.join(dir, 'fonts', 'faces.json'), '[]');
fs.writeFileSync(
  path.join(dir, 'baked.tsx'),
  'export default (<Composition id="baked" width={320} height={180} fps={30} duration={1} background="#202020"><Rect id="r" x={160} y={90} w={80} h={80} fill="#ff8800" /></Composition>);\n',
);
const rgba = (args: string[]) => {
  const r = spawnSync('ffmpeg', ['-loglevel', 'error', ...args, '-frames:v', '1', '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'], { maxBuffer: 2 ** 30 });
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr}`);
  return r.stdout;
};
const fixture = path.join(import.meta.dirname, '..', 'fixture', 'baked');
type Case = { name: string; width: number; px: Buffer };
const cases: Case[] = [
  { name: `${'1'.repeat(64)}.rgba.z`, width: 1920, px: rgba(['-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30']) },
  { name: `${'2'.repeat(64)}.rgba.z`, width: 1920, px: Buffer.alloc(1920 * 1080 * 4, 103) },
  { name: `${'a'.repeat(64)}.rgba.z`, width: 64, px: Buffer.from(Array.from({ length: 64 * 40 * 4 }, (_, i) => (i * 31) % 251)) },
];
for (const c of cases) {
  const file = path.join(dir, 'baked', c.name);
  const fixed = path.join(fixture, c.name);
  // the engine's fixture as Node wrote it once; the others baked now
  fs.writeFileSync(file, fs.existsSync(fixed) ? fs.readFileSync(fixed) : await encodeFrame(file, c.px, c.width));
}
const flipped = path.join(dir, 'baked', `${'3'.repeat(64)}.rgba.z`);
const bad = fs.readFileSync(path.join(dir, 'baked', cases[0]!.name));
bad[bad.length - 1]! ^= 1;
fs.writeFileSync(flipped, bad);

const server = await serve(Number(values.port), dir, { sources: dir });
const browser = await chromium.launch({
  headless: !values.headed,
  channel: values.channel,
  args: values.gpu
    ? ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist']
    : ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist'],
});
type Got = { pixels?: string; miss?: string; ms: number };
const results: { frame: string; bytes: number; packed: number; identical: boolean; miss?: string; ms: number }[] = [];
const logs: string[] = [];
let missed: Got;
try {
  const page = await browser.newPage();
  page.on('console', (m) => logs.push(m.text()));
  page.on('pageerror', (e) => logs.push(String(e)));
  await page.goto(`http://localhost:${values.port}/?source=baked.tsx&hold`);
  await page.waitForFunction(() => (window as any).moga, null, { timeout: 120_000 });
  const state = await page.evaluate(() => (window as any).moga);
  if (!state.ready) throw new Error(`the page did not load: ${JSON.stringify(state)}`);
  const ask = (name: string, size: number): Promise<Got> => page.evaluate(([n, s]) => (window as any).mogaBaked(`baked/${n}`, s), [name, size] as const);
  for (const c of cases) {
    // the first decode warms the worker's Wasm up; the second is timed
    await ask(c.name, c.px.length);
    const got = await ask(c.name, c.px.length);
    const px = got.pixels ? Buffer.from(got.pixels, 'base64') : undefined;
    results.push({
      frame: `${c.width}×${c.px.length / 4 / c.width}`,
      bytes: c.px.length,
      packed: fs.statSync(path.join(dir, 'baked', c.name)).size,
      identical: !!px && px.equals(c.px),
      miss: got.miss,
      ms: got.ms,
    });
  }
  missed = await ask(path.basename(flipped), cases[0]!.px.length);
} catch (e) {
  throw new Error(`${e}\n${logs.slice(0, 20).join('\n')}`);
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify({ frames: results, flippedByte: missed.miss ?? 'decoded' }, null, 2));
fs.rmSync(dir, { recursive: true, force: true });
const wrong = results.filter((r) => !r.identical);
if (wrong.length || missed.miss !== 'corrupt') {
  console.error(`baked frames: ${wrong.length} not identical; the damaged frame came back as ${missed.miss ?? 'pixels'}`);
  process.exit(1);
}
