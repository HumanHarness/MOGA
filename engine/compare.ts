// Draws the same frames of a composition two ways and says how far apart they are: the stage (moga still, Chromium's
// DOM and CSS, what renders today) and the GPU engine (engine/frames.ts, then moga-gpu). For each frame: PSNR over the
// whole frame, the share of pixels that differ by more than anti-aliasing (any channel by 12/255 or more, as the
// monkey's pixel oracle counts it), and a picture of where they differ.
//
//   node engine/compare.ts <project> <composition> --frames 0,30,60 [--theme light] [--out engine/out/compare]
//
// Build the engine first: cargo build --release --manifest-path engine/Cargo.toml
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { PNG } from 'pngjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    frames: { type: 'string' },
    theme: { type: 'string' },
    out: { type: 'string', default: 'engine/out/compare' },
  },
});
const [dir, composition] = positionals;
if (!dir || !composition || !values.frames) throw new Error('usage: node engine/compare.ts <project> <composition> --frames 0,30,60');
const repo = path.join(import.meta.dirname, '..');
const out = path.resolve(values.out!);
const ns = values.frames.split(',').map(Number);
const theme = values.theme ? ['--theme', values.theme] : [];

// the engine's frames
const listed = JSON.parse(
  execFileSync(process.execPath, [path.join(repo, 'engine/frames.ts'), dir, composition, '--frames', values.frames, '--out', out, ...theme], {
    encoding: 'utf8',
  }),
) as { list: string; faces: string; unsupported: string[] };
const bin = path.join(repo, 'engine/target/release/moga-gpu');
const timing = JSON.parse(
  execFileSync(bin, ['--frames', listed.list, '--faces', listed.faces, '--media', path.resolve(dir), '--out', path.join(out, 'gpu'), '--json'], {
    encoding: 'utf8',
  }),
);

// the stage's frames, from a project of its own so its out/ stays apart
const stills = JSON.parse(
  execFileSync(process.execPath, [path.join(repo, 'cli/moga.ts'), 'still', composition, JSON.stringify(ns.map((n) => `${n}f`)), ...theme], {
    cwd: path.resolve(dir),
    encoding: 'utf8',
  }),
) as { frame: number; file: string }[];

const read = (f: string) => PNG.sync.read(fs.readFileSync(f));
const rows = [];
fs.mkdirSync(path.join(out, 'diff'), { recursive: true });
for (const s of stills) {
  const a = read(path.join(path.resolve(dir), s.file));
  const b = read(path.join(out, 'gpu', `${String(s.frame).padStart(5, '0')}.png`));
  if (a.width !== b.width || a.height !== b.height) throw new Error(`frame ${s.frame}: ${a.width}×${a.height} against ${b.width}×${b.height}`);
  const diff = new PNG({ width: a.width, height: a.height });
  let se = 0,
    off = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    let worst = 0;
    // both over the same ground: the stage's PNG is opaque, the engine's is transparent where nothing is drawn
    for (let k = 0; k < 3; k++) {
      const d = a.data[i + k]! - b.data[i + k]!;
      se += d * d;
      worst = Math.max(worst, Math.abs(d));
    }
    if (worst >= 12) off++;
    const g = Math.round(a.data[i]! * 0.3 + a.data[i + 1]! * 0.59 + a.data[i + 2]! * 0.11);
    // where they differ, red as strong as the difference over the stage's frame greyed out
    diff.data[i] = worst >= 12 ? 255 : Math.round(g * 0.35 + 160);
    diff.data[i + 1] = worst >= 12 ? Math.max(0, 200 - worst * 2) : Math.round(g * 0.35 + 160);
    diff.data[i + 2] = worst >= 12 ? Math.max(0, 200 - worst * 2) : Math.round(g * 0.35 + 160);
    diff.data[i + 3] = 255;
  }
  const mse = se / ((a.data.length / 4) * 3);
  fs.writeFileSync(path.join(out, 'diff', `${String(s.frame).padStart(5, '0')}.png`), PNG.sync.write(diff));
  rows.push({
    frame: s.frame,
    psnr: mse ? +(10 * Math.log10((255 * 255) / mse)).toFixed(2) : Infinity,
    offShare: +(off / (a.data.length / 4)).toFixed(5),
  });
}
const report = {
  composition,
  adapter: timing.adapter,
  unsupported: listed.unsupported,
  frames: rows,
  stage: path.join(path.resolve(dir), 'out/stills', composition),
  gpu: path.join(out, 'gpu'),
  diff: path.join(out, 'diff'),
};
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
