// Exports one source with each encoder and says how close each video is to the engine's own frames, how large it is
// and how fast it was made: the platform's hardware encoder against libx264/libx265 on the same NV12 frames
// (engine/src/encode), and against today's export step (RGB frames piped to ffmpeg as `render` does, ops/encode.ts).
//
//   node engine/encode-compare.ts engine/fixture/source/film.tsx [--out engine/out/encode] [--runs ffmpeg:crf=18,hardware:crf=18,...]
//
// `--fps` is the source's frame rate (default 30). A run is `<encoder>[:codec=h264|h265][:crf=N|:quality=Q|:bitrate=K]`, encoder `ffmpeg`, `hardware` or `today`.
// Quality is PSNR and SSIM over RGB (each video decoded with the matrix it is tagged with), frame by frame against the
// PNGs the engine draws of the same frames. Build the engine first: cargo build --release --manifest-path engine/Cargo.toml
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

const DEFAULT_RUNS = [
  'today:crf=18',
  'ffmpeg:crf=18',
  'hardware:crf=18',
  'ffmpeg:crf=26',
  'hardware:crf=26',
  'ffmpeg:codec=h265:crf=18',
  'hardware:codec=h265:crf=18',
];

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: 'engine/out/encode' },
    runs: { type: 'string' },
    json: { type: 'boolean' },
    /** the source's frame rate (the reference PNGs carry none) */
    fps: { type: 'string', default: '30' },
  },
});
const [source] = positionals;
if (!source) throw new Error('usage: node engine/encode-compare.ts <source.tsx> [--runs …]');
const repo = path.join(import.meta.dirname, '..');
const bin = path.join(repo, 'engine/target/release/moga-gpu');
const out = path.resolve(values.out!);
const ref = path.join(out, 'ref');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(ref, { recursive: true });
// a path is made absolute: `measure` runs ffmpeg in the output folder
const ffmpegCommand = process.env.FFMPEG ?? 'ffmpeg';
const ffmpeg = /[\\/]/.test(ffmpegCommand) ? path.resolve(ffmpegCommand) : ffmpegCommand;

// the engine's own frames, the reference every video is measured against
const drawn = JSON.parse(execFileSync(bin, ['--source', source, '--out', ref, '--json'], { encoding: 'utf8' }));
const frames = fs
  .readdirSync(ref)
  .filter((f) => f.endsWith('.png'))
  .sort();
const first = Number(frames[0].slice(0, -4));
const fps = Number(values.fps);
const pattern = path.join(ref, '%05d.png');

type Row = { run: string; encoder: string; seconds: number; fps: number; kbps: number; psnr: number; psnrMin: number; ssim: number };
const rows: Row[] = [];
for (const run of (values.runs?.split(',') ?? DEFAULT_RUNS).map((r) => r.trim()).filter(Boolean)) {
  const [kind, ...opts] = run.split(':');
  const o = Object.fromEntries(opts.map((x) => x.split('='))) as Record<string, string>;
  const file = path.join(out, `${run.replace(/[:=]/g, '-')}.mp4`);
  let seconds: number;
  let encoder: string;
  if (kind === 'today') {
    // what `render` does after capture: RGB frames into ffmpeg, libx264 veryfast, yuv420p by ffmpeg's own conversion
    const codec = o.codec === 'h265' ? 'libx265' : 'libx264';
    const t = performance.now();
    const r = spawnSync(ffmpeg, [
      '-y',
      '-v',
      'error',
      '-framerate',
      String(fps),
      '-start_number',
      String(first),
      '-i',
      pattern,
      '-c:v',
      codec,
      '-preset',
      'veryfast',
      '-crf',
      o.crf ?? '18',
      '-g',
      String(fps * 2),
      '-pix_fmt',
      'yuv420p',
      file,
    ]);
    if (r.status !== 0) throw new Error(`${run}: ${r.stderr}`);
    seconds = (performance.now() - t) / 1e3;
    encoder = `ffmpeg ${codec} from RGB (today's export step only)`;
  } else {
    const rate = o.quality ? ['--quality', o.quality] : o.bitrate ? ['--bitrate', o.bitrate] : ['--crf', o.crf ?? '18'];
    const args = ['--source', source, '--encode', file, '--encoder', kind, '--codec', o.codec ?? 'h264', ...rate, '--json'];
    const r = spawnSync(bin, args, { encoding: 'utf8' });
    if (r.status !== 0) {
      console.error(`${run}: ${r.stderr.trim() || r.stdout.trim()}`);
      continue;
    }
    const report = JSON.parse(r.stdout.trim().split('\n').at(-1)!);
    seconds = report.seconds;
    encoder = report.summary.encoder;
  }
  rows.push({ run, encoder, seconds, fps: frames.length / seconds, kbps: (fs.statSync(file).size * 8) / (frames.length / fps) / 1000, ...measure(file) });
}

/** PSNR (mean and worst frame) and SSIM of a video against the reference PNGs, over RGB. The video is turned back into
 * RGB with the matrix and range it is tagged with (BT.601 and limited range when untagged, as ffmpeg encodes then), so
 * neither ffmpeg version's own guess decides the score. */
function measure(file: string) {
  const tags = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=color_space,color_range', '-of', 'json', file], {
    encoding: 'utf8',
  });
  const { color_space: space, color_range: range } = JSON.parse(tags).streams[0] as { color_space?: string; color_range?: string };
  const matrix = space === 'bt709' ? 'bt709' : 'bt601';
  const graph =
    `[0:v]scale=in_color_matrix=${matrix}:in_range=${range === 'pc' ? 'full' : 'limited'},format=rgb24,split[a1][a2];` +
    `[1:v]format=rgb24,split[b1][b2];` +
    // the log is named relative to ffmpeg's working folder: a full path in a filtergraph needs its `:` (a Windows
    // drive), `\`, `'`, `,`, `;` and `[` escaped twice over
    `[a1][b1]psnr=stats_file=psnr.log[p];[a2][b2]ssim[s];[p][s]vstack`;
  const r = spawnSync(
    ffmpeg,
    ['-v', 'info', '-i', file, '-framerate', String(fps), '-start_number', String(first), '-i', pattern, '-lavfi', graph, '-f', 'null', '-'],
    { encoding: 'utf8', cwd: out },
  );
  const psnr = Number(/PSNR .* average:([\d.inf]+)/.exec(r.stderr)?.[1]);
  const ssim = Number(/SSIM .* All:([\d.]+)/.exec(r.stderr)?.[1]);
  const perFrame = fs
    .readFileSync(path.join(out, 'psnr.log'), 'utf8')
    .split('\n')
    .map((l) => Number(/psnr_avg:([\d.inf]+)/.exec(l)?.[1]))
    .filter((v) => !Number.isNaN(v));
  return { psnr, psnrMin: Math.min(...perFrame), ssim };
}

if (values.json) console.log(JSON.stringify({ source, frames: frames.length, drawn: drawn.adapter, rows }, null, 2));
else {
  console.log(`${source}: ${frames.length} frames, ${drawn.size.join('×')}, drawn on ${drawn.adapter.name} (${drawn.adapter.backend})\n`);
  console.log('| run | encoder | PSNR dB (worst frame) | SSIM | kbps | export s | frames/s |');
  console.log('|---|---|---|---|---|---|---|');
  for (const r of rows)
    console.log(
      `| ${r.run} | ${r.encoder} | ${r.psnr.toFixed(2)} (${r.psnrMin.toFixed(2)}) | ${r.ssim.toFixed(5)} | ${r.kbps.toFixed(0)} | ${r.seconds.toFixed(2)} | ${r.fps.toFixed(1)} |`,
    );
}
