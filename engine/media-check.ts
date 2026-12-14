// Checks this platform's media backend (engine/src/media) against the stills renders paint: makes a few clips with
// ffmpeg (H.264 with B-frames, 24 fps, HEVC, ProRes, a phone video stored on its side), then runs `moga-media` on each
// at the film rates MOGA uses, forward and shuffled (seeking), and prints one line per run.
//
//   cargo build --release --manifest-path engine/Cargo.toml
//   node engine/media-check.ts [--backend native|ffmpeg|avfoundation|mediafoundation|web] [--out engine/out/media]
//   (web: the engine worker's driver in Chromium, engine/web/media-check.ts, with engine/pkg built)

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const arg = (name: string, def: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : def;
};
const backend = arg('--backend', 'native');
// clips made by an earlier version of this list are made again: the folder is named for it
const out = path.resolve(arg('--out', 'engine/out/media-v2'));
const bin = path.resolve('engine/target/release/moga-media');
fs.mkdirSync(out, { recursive: true });

// tagged BT.709 as cameras and phones tag it: an untagged clip is converted as BT.601 by ffmpeg and as BT.709 by
// AVFoundation, so only a tagged one can show whether two backends agree
const src = (s: number, size: string, rate: number) => [
  '-f',
  'lavfi',
  '-i',
  `testsrc2=size=${size}:rate=${rate}:duration=${s}`,
  '-vf',
  'scale=out_color_matrix=bt709:out_range=tv',
  '-colorspace',
  'bt709',
  '-color_primaries',
  'bt709',
  '-color_trc',
  'bt709',
  '-color_range',
  'tv',
];
const clips: { name: string; args: string[]; rates: number[]; turn?: number }[] = [
  { name: 'h264-30.mp4', args: [...src(4, '1280x720', 30), '-c:v', 'libx264', '-g', '30', '-bf', '2', '-pix_fmt', 'yuv420p'], rates: [30, 60, 24] },
  { name: 'h264-24.mp4', args: [...src(3, '960x540', 24), '-c:v', 'libx264', '-g', '48', '-pix_fmt', 'yuv420p'], rates: [60, 30] },
  {
    name: 'hevc-60.mp4',
    args: [...src(2, '1920x1080', 60), '-c:v', 'libx265', '-tag:v', 'hvc1', '-x265-params', 'log-level=error', '-pix_fmt', 'yuv420p'],
    rates: [60, 30],
  },
  { name: 'prores-25.mov', args: [...src(2, '1280x720', 25), '-c:v', 'prores_ks', '-profile:v', '2'], rates: [30] },
  // stored landscape, shown upright: a quarter turn in the track's display matrix
  { name: 'turned-30.mp4', args: [...src(2, '640x360', 30), '-c:v', 'libx264', '-pix_fmt', 'yuv420p'], rates: [30], turn: 90 },
];

let failed = 0;
for (const c of clips) {
  const file = path.join(out, c.name);
  if (!fs.existsSync(file)) {
    const made = c.turn ? file + '.flat.mp4' : file;
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...c.args, made], { stdio: 'inherit' });
    if (r.status) throw new Error(`ffmpeg could not make ${c.name}`);
    // the display matrix is set on a copy of the stream, as a phone writes it
    if (c.turn) {
      const t = spawnSync('ffmpeg', ['-v', 'error', '-y', '-display_rotation', String(c.turn), '-i', made, '-c', 'copy', file], { stdio: 'inherit' });
      fs.rmSync(made);
      if (t.status) throw new Error(`ffmpeg could not turn ${c.name}`);
    }
  }
  for (const fps of c.rates)
    for (const order of ['forward', 'shuffled']) {
      const shuffle = order === 'shuffled' ? ['--shuffle'] : [];
      const r =
        backend === 'web'
          ? spawnSync(process.execPath, [path.resolve('engine/web/media-check.ts'), file, '--fps', String(fps), ...shuffle], { encoding: 'utf8' })
          : spawnSync(bin, [file, '--fps', String(fps), '--backend', backend, ...shuffle], { encoding: 'utf8' });
      let j: any = null;
      try {
        j = JSON.parse(r.stdout);
      } catch {}
      if (!j) {
        failed++;
        console.log(`${c.name} @${fps} ${order}: ${(r.stderr ?? String(r.error)).trim() || 'no output'}`);
        continue;
      }
      if (j.wrong.length) failed++;
      const psnr = j.worstPsnr === null ? 'exact' : `${j.worstPsnr.toFixed(1)} dB`;
      console.log(
        `${c.name} @${fps} ${order}: ${j.backend}, ${j.stills} stills ${j.size.join('x')}, ` +
          `${j.wrong.length ? `${j.wrong.length} WRONG (first: still ${j.wrong[0].still} looks like ${j.wrong[0].looksLike})` : 'every frame right'}, ` +
          `worst ${psnr}` +
          (j.openMs === undefined
            ? ''
            : `, open ${j.openMs.toFixed(1)} ms, decode median ${j.decodeMs.median.toFixed(2)} ms p90 ${j.decodeMs.p90.toFixed(2)} ms`),
      );
    }
}
process.exit(failed ? 1 : 0);
