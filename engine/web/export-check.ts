// The browser's export (runtime/engine-export.ts: the engine's planes, encoded by WebCodecs, muxed by Mediabunny)
// against the desktop's (moga-gpu --encode, ffmpeg's libx264), in two parts:
//   planes: every frame's Y′CbCr planes as the browser's engine hands them to its encoder, against the desktop's own
//           (its export at CRF 0, lossless, decoded): the same drawing and the same conversion, before any encoder.
//   film:   the two MP4s at the same constant quality (--crf, the desktop's 18 unless set), decoded by ffmpeg frame by
//           frame, against each other and each against the desktop's planes. Here only the two encoders differ: the
//           browser's (OpenH264 in Chromium on Linux; the GPU's elsewhere) and x264.
// PSNR over all three planes, 8-bit. Prints a JSON summary; --min-psnr fails (exit 1) when a frame's planes are further
// apart than that, --min-film-psnr when a frame of the two films is; and when the films differ in length or tags.
//
//   node engine/web/export-check.ts [--source layers.tsx] [--frames 0,30] [--crf 18] [--min-psnr 55] [--min-film-psnr 40]
//                                   [--keep dir] [--gpu --headed] [--channel chrome|msedge]
//   --channel runs the browser installed on the machine (its own H.264 encoder: the GPU's on Windows and macOS).
//   (moga-gpu built: cargo build --release --bin moga-gpu; the Wasm package in engine/pkg)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { sourceFiles } from '../../ops/engine-preview.ts';
import { writeFaces } from '../fonts.ts';
import { serve } from './serve.ts';

const { values } = parseArgs({
  options: {
    source: { type: 'string', default: 'layers.tsx' },
    frames: { type: 'string', default: '0,30' },
    crf: { type: 'string', default: '18' },
    'min-psnr': { type: 'string' },
    'min-film-psnr': { type: 'string' },
    'moga-gpu': { type: 'string' },
    keep: { type: 'string' },
    port: { type: 'string', default: '5194' },
    gpu: { type: 'boolean' },
    headed: { type: 'boolean' },
    channel: { type: 'string' },
  },
});
const engine = path.join(import.meta.dirname, '..');
const sources = values.source!.includes('/') ? path.dirname(path.resolve(values.source!)) : path.join(engine, 'fixture', 'source');
const source = path.basename(values.source!);
const [from, to] = values.frames!.split(',').map(Number) as [number, number];
const crf = Number(values.crf);
const dir = values.keep ? path.resolve(values.keep) : fs.mkdtempSync(path.join(os.tmpdir(), 'moga-export-check-'));
fs.mkdirSync(dir, { recursive: true });

// the faces its text needs, for both builds: the device's own fonts are not reachable from the browser
const { files } = sourceFiles(path.join(sources, source));
writeFaces(path.join(dir, 'fonts'), Object.values(files).join(''));

// the desktop's exports of frames [from, to): lossless (its planes as they are) and at the quality asked
const gpuBin =
  values['moga-gpu'] ??
  ['release', 'debug'].map((p) => path.join(engine, 'target', p, process.platform === 'win32' ? 'moga-gpu.exe' : 'moga-gpu')).find((p) => fs.existsSync(p));
if (!gpuBin) throw new Error('no moga-gpu: cargo build --release --bin moga-gpu');
const native = (file: string, q: number) => {
  const run = spawnSync(
    gpuBin,
    // prettier-ignore
    [
      '--source', path.join(sources, source), '--from', String(from), '--to', String(to - 1),
      '--faces', path.join(dir, 'fonts', 'faces.json'), '--no-device-fonts',
      '--encode', file, '--encoder', 'ffmpeg', '--crf', String(q), '--keyframe', '2',
    ],
    { encoding: 'utf8' },
  );
  if (run.status !== 0) throw new Error(`moga-gpu: ${run.stderr}`);
  return file;
};
const truthMp4 = native(path.join(dir, 'native-lossless.mp4'), 0);
const nativeMp4 = native(path.join(dir, 'native.mp4'), crf);

// the browser's planes and its export of the same frames, from one engine
const server = await serve(Number(values.port), dir, { sources });
const browser = await chromium.launch({
  headless: !values.headed,
  channel: values.channel,
  args: values.gpu
    ? ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist']
    : ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist'],
});
const webMp4 = path.join(dir, 'web.mp4');
const webPlanes: Buffer[] = [];
let exported: Record<string, unknown>;
const logs: string[] = [];
try {
  const page = await browser.newPage();
  page.on('console', (m) => logs.push(m.text()));
  page.on('pageerror', (e) => logs.push(String(e)));
  await page.goto(`http://localhost:${values.port}/?source=${source}&hold`);
  await page.waitForFunction(() => (window as any).moga, null, {
    timeout: 120_000,
  });
  const state = await page.evaluate(() => (window as any).moga);
  if (!state.ready) throw new Error(`the page did not load ${source}: ${JSON.stringify(state)}`);
  for (let f = from; f < to; f++) webPlanes.push(Buffer.from(await page.evaluate((n) => (window as any).mogaPlanes(n), f), 'base64'));
  const { bytes, ...rest } = await page.evaluate((o) => (window as any).mogaExport(o), { from, to, crf });
  fs.writeFileSync(webMp4, Buffer.from(bytes, 'base64'));
  exported = { ...rest, where: state.where };
} catch (e) {
  throw new Error(`${e}\n${logs.slice(0, 20).join('\n')}`);
} finally {
  await browser.close();
  server.close();
}

/** A film's frames as ffmpeg decodes them, 8-bit 4:2:0 planes (Y, then Cb, then Cr), and how it is tagged. */
const decode = (file: string) => {
  const probe = JSON.parse(
    spawnSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height,codec_name,profile,pix_fmt,color_space,color_range,color_primaries,color_transfer',
        '-of',
        'json',
        file,
      ],
      { encoding: 'utf8' },
    ).stdout,
  ).streams[0];
  const raw = spawnSync('ffmpeg', ['-loglevel', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-'], { maxBuffer: 2 ** 31 });
  if (raw.status !== 0) throw new Error(`ffmpeg ${file}: ${raw.stderr}`);
  const size = (probe.width * probe.height * 3) / 2;
  const frames: Buffer[] = [];
  for (let at = 0; at + size <= raw.stdout.length; at += size) frames.push(raw.stdout.subarray(at, at + size));
  return { probe, frames };
};
const psnr = (a: Buffer, b: Buffer) => {
  let se = 0;
  for (let k = 0; k < a.length; k++) se += (a[k]! - b[k]!) ** 2;
  return se ? +(10 * Math.log10((255 * 255) / (se / a.length))).toFixed(2) : 99;
};
/** NV12 (CbCr interleaved) as 4:2:0 planes, Cb then Cr: how ffmpeg hands the desktop's frames back. */
const planar = (nv12: Buffer, w: number, h: number) => {
  const out = Buffer.alloc(nv12.length);
  nv12.copy(out, 0, 0, w * h);
  const n = (w * h) / 4;
  for (let i = 0; i < n; i++) {
    out[w * h + i] = nv12[w * h + 2 * i]!;
    out[w * h + n + i] = nv12[w * h + 2 * i + 1]!;
  }
  return out;
};
const truth = decode(truthMp4);
const film = decode(nativeMp4);
const web = decode(webMp4);
const { width: w, height: h } = truth.probe;
const stats = (dbs: number[]) => {
  const s = [...dbs].sort((p, q) => p - q);
  return { worst: s[0] ?? null, median: s[s.length >> 1] ?? null };
};
const per = (a: Buffer[], b: Buffer[]) => a.slice(0, Math.min(a.length, b.length)).map((x, i) => psnr(x, b[i]!));
const planes = webPlanes.map((p, i) => psnr(planar(p, w, h), truth.frames[i]!));
const films = per(web.frames, film.frames);
const summary = {
  source,
  frames: [from, to],
  crf,
  planes: { ...stats(planes), perFrame: planes },
  film: {
    webVsNative: { ...stats(films), perFrame: films },
    nativeVsPlanes: stats(per(film.frames, truth.frames)),
    webVsPlanes: stats(per(web.frames, truth.frames)),
  },
  native: {
    ...film.probe,
    frames: film.frames.length,
    bytes: fs.statSync(nativeMp4).size,
  },
  web: {
    ...web.probe,
    frames: web.frames.length,
    bytes: fs.statSync(webMp4).size,
    ...exported,
  },
  kept: values.keep ? dir : undefined,
};
console.log(JSON.stringify(summary, null, 2));
if (!values.keep) fs.rmSync(dir, { recursive: true, force: true });
const fail = (why: string) => {
  console.error(why);
  process.exitCode = 1;
};
if (webPlanes.length !== to - from || film.frames.length !== to - from || web.frames.length !== to - from)
  fail(`frames: planes ${webPlanes.length}, native ${film.frames.length}, web ${web.frames.length}, asked ${to - from}`);
// the web's film is tagged BT.709 SDR, limited range, as the desktop asks ffmpeg to tag its own (an older ffmpeg leaves
// the primaries and transfer of the desktop's film untagged: compared only where it has them)
const BT709 = { color_space: 'bt709', color_range: 'tv', color_primaries: 'bt709', color_transfer: 'bt709', pix_fmt: 'yuv420p' } as const;
for (const [k, v] of Object.entries(BT709)) {
  if (web.probe[k] !== v) fail(`${k}: web ${web.probe[k]}, not ${v}`);
  if (film.probe[k] !== undefined && film.probe[k] !== web.probe[k]) fail(`${k}: native ${film.probe[k]}, web ${web.probe[k]}`);
}
const under = (dbs: number[], floor: string | undefined, what: string) => {
  if (floor === undefined) return;
  const low = dbs.map((db, i) => [from + i, db] as const).filter(([, db]) => db < Number(floor));
  if (low.length) fail(`${what} under ${floor} dB: ${low.map(([f, db]) => `${f} (${db})`).join(', ')}`);
};
under(planes, values['min-psnr'], 'planes');
under(films, values['min-film-psnr'], 'film frames');
