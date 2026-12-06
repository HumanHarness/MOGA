// Bench (macOS): the bake's encoder at a few bitrates (ops/registry/bake.ts): for each second of a stretch, the frames
// as the bake renders them, encoded as one segment each with VideoToolbox (HEVC and H.264), then the size and the PSNR of
// every decoded frame against its rendered picture (mean, and the worst frame of the stretch).
//   node bench/bake-mac/rate.ts [--composition moga-promo] [--from 40] [--to 48] [--rates 8M,12M,20M]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createContext } from '../../ops/context.ts';

const REPO = path.resolve(import.meta.dirname, '../..');
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1]! : d;
};
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bake-rate-'));
fs.cpSync(path.join(REPO, 'examples/sample'), project, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const composition = arg('composition', 'moga-promo');
const ctx = createContext(project);
const c = ctx.project.compiled({ composition });
const fps = Math.round(c.meta.fps);
const from = Number(arg('from', '40')),
  to = Number(arg('to', '48'));
const rates = arg('rates', '8M,12M,20M').split(',');
const codecs = ['hevc_videotoolbox', 'h264_videotoolbox'];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bake-rate-out-'));
const seconds: { s: number; files: string[] }[] = [];
for (let s = from; s < to; s++) {
  const r = await ctx.renderer.run(
    ctx.renderer.renderToCache(
      { composition },
      { range: { fromFrame: s * fps, toFrame: (s + 1) * fps, from: s, to: s + 1, frames: fps }, scale: 1, quality: 97, workers: 4, alpha: true },
    ),
  );
  seconds.push({ s, files: r.files });
}
const rows: Record<string, unknown>[] = [];
for (const codec of codecs)
  for (const rate of rates) {
    let bytes = 0,
      sum = 0,
      n = 0,
      worst = Infinity,
      ms = 0;
    for (const { s, files } of seconds) {
      const input = Buffer.concat(files.map((f) => fs.readFileSync(f)));
      const out = path.join(tmp, `${codec}-${rate}-${s}.mp4`);
      const t0 = Date.now();
      const tag = codec.startsWith('hevc') ? ['-tag:v', 'hvc1'] : [];
      const e = spawnSync(
        'ffmpeg',
        [
          '-v',
          'error',
          '-y',
          '-f',
          'image2pipe',
          '-framerate',
          String(fps),
          '-i',
          '-',
          '-c:v',
          codec,
          '-b:v',
          rate,
          ...tag,
          '-pix_fmt',
          'yuv420p',
          '-g',
          String(fps),
          '-an',
          '-f',
          'mp4',
          out,
        ],
        { input, maxBuffer: 1 << 28 },
      );
      ms += Date.now() - t0;
      if (e.status !== 0) throw new Error(String(e.stderr));
      bytes += fs.statSync(out).size;
      const p = spawnSync(
        'ffmpeg',
        [
          '-v',
          'error',
          '-i',
          out,
          '-f',
          'image2pipe',
          '-framerate',
          String(fps),
          '-i',
          '-',
          '-lavfi',
          '[0]format=rgb24[a];[1]format=rgb24[b];[a][b]psnr=stats_file=-',
          '-f',
          'null',
          '-',
        ],
        { input, maxBuffer: 1 << 28, encoding: 'buffer' },
      );
      for (const l of String(p.stdout).split('\n')) {
        const m = /psnr_avg:(\S+)/.exec(l);
        if (!m) continue;
        const v = m[1] === 'inf' ? 99 : Number(m[1]);
        sum += v;
        n++;
        worst = Math.min(worst, v);
      }
    }
    const row = {
      codec,
      rate,
      MBperSecondOfFilm: +(bytes / seconds.length / 1e6).toFixed(2),
      encodeFps: +((seconds.length * fps) / (ms / 1000)).toFixed(0),
      psnrMean: +(sum / n).toFixed(1),
      psnrWorst: +worst.toFixed(1),
    };
    rows.push(row);
    console.log(row);
  }
fs.rmSync(tmp, { recursive: true, force: true });
fs.rmSync(project, { recursive: true, force: true });
process.exit(0);
