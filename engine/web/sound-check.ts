// The engine's mixer in the browser (engine/src/mix.rs through the protocol's `sound` and `mix`, the sounds decoded by
// the browser) against the desktop's mix today (ops/sound-mix.ts: ffmpeg's atrim, afade, volume, adelay and amix),
// before any encoder: both as 48 kHz stereo floats, compared as a signal-to-noise ratio in dB. Two tones (WAV, made
// here with ffmpeg) are placed, trimmed, faded, set to a volume and to keyframed gain, so every part of the mix is
// used. Then the browser's export carries the mix (AAC, or Opus where Chromium has no AAC), checked for length. Prints a JSON summary; --min-snr fails
// (exit 1) under that, or when the film has no sound.
//
//   node engine/web/sound-check.ts [--min-snr 60] [--gpu --headed] [--channel chrome]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { gainExpr } from '../../ops/sound-mix.ts';
import { serve } from './serve.ts';

const { values } = parseArgs({
  options: {
    'min-snr': { type: 'string' },
    port: { type: 'string', default: '5197' },
    gpu: { type: 'boolean' },
    headed: { type: 'boolean' },
    channel: { type: 'string' },
  },
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-sound-check-'));
fs.mkdirSync(path.join(dir, 'media'));
fs.mkdirSync(path.join(dir, 'fonts'));
fs.writeFileSync(path.join(dir, 'fonts', 'faces.json'), '[]');
const ff = (args: string[]) => {
  const r = spawnSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], { maxBuffer: 2 ** 31 });
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr}`);
  return r.stdout;
};
// two tones, 48 kHz stereo 16-bit WAV, so both decoders read the same samples
ff(['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=4', '-ac', '2', '-c:a', 'pcm_s16le', path.join(dir, 'media', 'a.wav')]);
ff(['-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000:duration=4', '-ac', '2', '-c:a', 'pcm_s16le', path.join(dir, 'media', 'b.wav')]);
fs.writeFileSync(
  path.join(dir, 'sound.tsx'),
  'export default (<Composition id="sound" width={320} height={180} fps={30} duration={3} background="#202020"><Rect id="r" x={160} y={90} w={80} h={80} fill="#ff8800" /></Composition>);\n',
);
type S = { src: string; at?: number; in?: number; dur?: number; volume?: number; fadeIn?: number; fadeOut?: number; gain?: [number, number][] };
const sounds: S[] = [
  { src: 'media/a.wav', at: 0.25, in: 0.5, dur: 2, volume: 0.6, fadeIn: 0.3, fadeOut: 0.5 },
  {
    src: 'media/b.wav',
    at: 1,
    gain: [
      [0, 0],
      [1, 0.8],
      [1.5, 0.2],
    ],
  },
];
const [from, len] = [0, 3];

// the desktop's mix: ops/sound-mix.ts's filter graph (its keyframed gain at every sample), written as floats instead of muxed under a picture, and cut by
// `-t` rather than by its closing `atrim` (with ffmpeg 6.1 that atrim, after a sound trimmed and delayed, ends the mix
// a quarter second in)
const inputs: string[] = [];
const chains = sounds.map((s, i) => {
  inputs.push('-i', path.join(dir, s.src));
  const at = (s.at ?? 0) - from;
  const skip = (s.in ?? 0) + Math.max(0, -at);
  const dur = Math.max(0, (s.dur ?? Infinity) - Math.max(0, -at));
  const f = [`atrim=start=${skip.toFixed(3)}${Number.isFinite(dur) ? ':duration=' + dur.toFixed(3) : ''}`, 'asetpts=PTS-STARTPTS'];
  if (s.fadeIn) f.push(`afade=t=in:d=${s.fadeIn}`);
  if (s.fadeOut && Number.isFinite(dur)) f.push(`afade=t=out:st=${Math.max(0, dur - s.fadeOut).toFixed(3)}:d=${s.fadeOut}`);
  // a keyframed gain at every sample (aeval), where the desktop's volume=…:eval=frame steps it once per decoded frame
  // (1,024 samples): the same line, followed rather than sampled
  f.push(
    s.gain ? `aeval='val(ch)*(${gainExpr(s.gain, Math.max(0, -at))})':c=same` : `volume=${s.volume ?? 1}`,
    `adelay=${Math.round(Math.max(0, at) * 1000)}:all=1`,
  );
  return `[${i}:a]${f.join(',')}[a${i}]`;
});
const graph = [...chains, `${sounds.map((_, i) => `[a${i}]`).join('')}amix=inputs=${sounds.length}:normalize=0:dropout_transition=0,apad[mix]`].join(';');
const desktop = new Float32Array(
  new Uint8Array(ff([...inputs, '-filter_complex', graph, '-map', '[mix]', '-t', String(len), '-ac', '2', '-ar', '48000', '-f', 'f32le', '-'])).buffer,
);

const server = await serve(Number(values.port), dir, { sources: dir });
const browser = await chromium.launch({
  headless: !values.headed,
  channel: values.channel,
  args: values.gpu
    ? ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist']
    : ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist'],
});
let engine: Float32Array;
let film: { bytes: string; [k: string]: unknown };
const logs: string[] = [];
try {
  const page = await browser.newPage();
  page.on('console', (m) => logs.push(m.text()));
  page.on('pageerror', (e) => logs.push(String(e)));
  await page.goto(`http://localhost:${values.port}/?source=sound.tsx&hold`);
  await page.waitForFunction(() => (window as any).moga, null, { timeout: 120_000 });
  const state = await page.evaluate(() => (window as any).moga);
  if (!state.ready) throw new Error(`the page did not load: ${JSON.stringify(state)}`);
  const mixed: string = await page.evaluate(([s, f, l]) => (window as any).mogaMix(s, f, l), [sounds, from, len] as const);
  const b = Buffer.from(mixed, 'base64');
  engine = new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
  film = await page.evaluate((o) => (window as any).mogaExport(o), { from: 0, to: 90, sounds });
} catch (e) {
  throw new Error(`${e}\n${logs.slice(0, 20).join('\n')}`);
} finally {
  await browser.close();
  server.close();
}

// signal to noise: the desktop's mix as the signal, the difference as the noise
const n = Math.min(engine.length, desktop.length);
let sig = 0,
  noise = 0,
  worst = 0;
for (let i = 0; i < n; i++) {
  sig += desktop[i]! ** 2;
  const d = engine[i]! - desktop[i]!;
  noise += d * d;
  worst = Math.max(worst, Math.abs(d));
}
const snr = noise ? +(10 * Math.log10(sig / noise)).toFixed(2) : 99;
const mp4 = path.join(dir, 'film.mp4');
fs.writeFileSync(mp4, Buffer.from(film.bytes, 'base64'));
const probe = JSON.parse(
  spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name,sample_rate,channels,duration', '-of', 'json', mp4], {
    encoding: 'utf8',
  }).stdout,
).streams[0];
console.log(
  JSON.stringify(
    { samples: { engine: engine.length / 2, desktop: desktop.length / 2 }, snrDb: snr, worstDifference: +worst.toFixed(6), filmSound: probe ?? null },
    null,
    2,
  ),
);
fs.rmSync(dir, { recursive: true, force: true });
const fail = (why: string) => {
  console.error(why);
  process.exitCode = 1;
};
if (Math.abs(engine.length - desktop.length) > 2 * 48) fail(`lengths: engine ${engine.length / 2}, desktop ${desktop.length / 2} samples`);
if (values['min-snr'] !== undefined && snr < Number(values['min-snr'])) fail(`the mixes are ${snr} dB apart, under ${values['min-snr']}`);
if (!probe || !['aac', 'opus'].includes(probe.codec_name) || Math.abs(Number(probe.duration) - len) > 0.1) fail(`the film's sound: ${JSON.stringify(probe)}`);
