// Checks the engine's colour (docs/decisions/colour.md): frames drawn as Display P3, PQ and HLG come back to the sRGB
// frame by the standards' own formulas; the videos written in each space decode, by the matrix they are tagged with,
// to the engine's own frames; and those videos drawn back as footage land on the original frame.
//
//   node engine/colour-check.ts [--out <dir>] [--encoder ffmpeg|auto]
//
// Its files (frames, videos, the clips' sources) go to a folder under the system's temporary folder unless --out says.
//
// Needs moga-gpu built (`cargo build --release --manifest-path engine/Cargo.toml`, or MOGA_GPU), ffmpeg and ffprobe.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = import.meta.dirname;
const arg = (name: string, d: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1]! : d;
};
const out = path.resolve(arg('--out', path.join(os.tmpdir(), 'moga-colour-check')));
const encoder = arg('--encoder', 'ffmpeg');
const gpu = process.env.MOGA_GPU ?? path.join(here, 'target/release/moga-gpu');
const film = path.join(here, 'fixture/source/film.tsx');
const FRAME = 30;
let failed = 0;

function run(cmd: string, args: string[]): Buffer {
  const r = spawnSync(cmd, args, { maxBuffer: 1 << 30 });
  if (r.status) throw new Error(`${cmd} ${args.join(' ')}\n${r.stderr.toString().trim()}`);
  return r.stdout;
}
function check(what: string, ok: boolean, said: string) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${said}`);
  if (!ok) failed++;
}

/** RGB of a PNG (or a video's frame FRAME, read with `matrix`), 0 to 1, as 16-bit values. */
function rgb(file: string, matrix?: string): Float64Array {
  const vf = matrix ? [`select=eq(n\\,${FRAME}),scale=in_color_matrix=${matrix}:in_range=tv:flags=bicubic+accurate_rnd+full_chroma_int`] : [];
  const raw = run('ffmpeg', ['-v', 'error', '-i', file, ...(vf.length ? ['-vf', vf[0]!] : []), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb48le', '-']);
  const v = new Float64Array(raw.length / 2);
  for (let i = 0; i < v.length; i++) v[i] = raw.readUInt16LE(i * 2) / 65535;
  return v;
}
const psnr = (a: Float64Array, b: Float64Array) => {
  let se = 0;
  for (let i = 0; i < a.length; i++) se += (a[i]! - b[i]!) ** 2;
  return 10 * Math.log10(1 / (se / a.length));
};

// the standards' formulas, written again here rather than taken from the engine
const srgbDec = (v: number) => Math.sign(v) * (Math.abs(v) <= 0.04045 ? Math.abs(v) / 12.92 : ((Math.abs(v) + 0.055) / 1.055) ** 2.4);
const srgbEnc = (l: number) => (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);
const [m1, m2, c1, c2, c3] = [2610 / 16384, (2523 / 4096) * 128, 3424 / 4096, (2413 / 4096) * 32, (2392 / 4096) * 32];
const pqEotf = (v: number) => {
  const p = Math.max(v, 0) ** (1 / m2);
  return 10000 * (Math.max(p - c1, 0) / (c2 - c3 * p)) ** (1 / m1);
};
const [A, B] = [0.17883277, 1 - 4 * 0.17883277];
const C = 0.5 - A * Math.log(4 * A);
const hlgInv = (v: number) => (v <= 0.5 ? (v * v) / 3 : (Math.exp((v - C) / A) + B) / 12);
// BT.2087 / EG 432-1's matrices to BT.709, derived from the primaries
type M = number[][];
function toXyz(p: number[][]): M {
  const col = ([x, y]: number[]) => [x! / y!, 1, (1 - x! - y!) / y!];
  const [r, g, b] = p.map(col) as [number[], number[], number[]];
  const m = [0, 1, 2].map((i) => [r[i]!, g[i]!, b[i]!]);
  const s = mulv(inv(m), col([0.3127, 0.329]));
  return m.map((row) => row.map((v, j) => v * s[j]!));
}
function inv(m: M): M {
  type Row = [number, number, number];
  const [[a, b, c], [d, e, f], [g, h, i]] = m as [Row, Row, Row];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  return [
    [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
    [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ];
}
const mul = (a: M, b: M): M => a.map((r) => [0, 1, 2].map((j) => r[0]! * b[0]![j]! + r[1]! * b[1]![j]! + r[2]! * b[2]![j]!));
const mulv = (m: M, v: number[]) => m.map((r) => r[0]! * v[0]! + r[1]! * v[1]! + r[2]! * v[2]!);
const BT709 = [
  [0.64, 0.33],
  [0.3, 0.6],
  [0.15, 0.06],
];
const P3 = [
  [0.68, 0.32],
  [0.265, 0.69],
  [0.15, 0.06],
];
const BT2020 = [
  [0.708, 0.292],
  [0.17, 0.797],
  [0.131, 0.046],
];
const to709 = (p: number[][]) => mul(inv(toXyz(BT709)), toXyz(p));

/** An encoded pixel of `space` back to sRGB-encoded, 0 to 1. */
function back(space: string, px: number[]): number[] {
  let lin: number[];
  if (space === 'p3') lin = mulv(to709(P3), px.map(srgbDec));
  else if (space === 'pq')
    lin = mulv(
      to709(BT2020),
      px.map((v) => pqEotf(v) / 203),
    );
  else {
    const e = px.map(hlgInv);
    const y = 0.2627 * e[0]! + 0.678 * e[1]! + 0.0593 * e[2]!;
    lin = mulv(
      to709(BT2020),
      e.map((v) => (v * 1000 * Math.max(y, 0) ** 0.2) / 203),
    );
  }
  return lin.map((l) => srgbEnc(Math.min(Math.max(l, 0), 1)));
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'media'), { recursive: true });
const png = (space: string) => path.join(out, space, `${String(FRAME).padStart(5, '0')}.png`);
for (const space of ['srgb', 'p3', 'pq', 'hlg'])
  run(gpu, ['--source', film, '--colour', space, '--from', String(FRAME), '--to', String(FRAME), '--out', path.join(out, space)]);
const ref = rgb(png('srgb'));

// 1. the frame in each space, back to sRGB by the formulas
for (const space of ['p3', 'pq', 'hlg']) {
  const img = rgb(png(space));
  let max = 0;
  let sum = 0;
  for (let i = 0; i < img.length; i += 3) {
    const b = back(space, [img[i]!, img[i + 1]!, img[i + 2]!]);
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(b[c]! - ref[i + c]!) * 255;
      max = Math.max(max, d);
      sum += d;
    }
  }
  check(`${space} frame back to sRGB`, max <= 2, `max ${max.toFixed(2)}, mean ${(sum / img.length).toFixed(3)} levels of 255`);
}

// 2. each space as a video, decoded by its tags against the engine's own frame
const videos: [string, string, string, string, string[]][] = [
  ['srgb.mp4', 'srgb', 'h264', 'bt709', ['bt709', 'bt709', 'bt709', 'yuv420p']],
  ['p3.mp4', 'p3', 'h265', 'bt709', ['smpte432', 'bt709', 'bt709', 'yuv420p']],
  ['pq.mp4', 'pq', 'h265', 'bt2020', ['bt2020', 'smpte2084', 'bt2020nc', 'yuv420p10le']],
  ['hlg.mp4', 'hlg', 'h265', 'bt2020', ['bt2020', 'arib-std-b67', 'bt2020nc', 'yuv420p10le']],
  ['pq.mov', 'pq', 'prores', 'bt2020', ['bt2020', 'smpte2084', 'bt2020nc', 'yuv422p10le']],
];
for (const [file, space, codec, matrix, tags] of videos) {
  const v = path.join(out, 'media', file);
  run(gpu, ['--source', film, '--colour', space, '--codec', codec, '--encoder', encoder, '--to', String(FRAME + 10), '--encode', v]);
  const probe = JSON.parse(
    run('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=color_primaries,color_transfer,color_space,pix_fmt',
      '-of',
      'json',
      v,
    ]).toString(),
  ).streams[0];
  const got = [probe.color_primaries, probe.color_transfer, probe.color_space, probe.pix_fmt];
  check(`${file} tags`, got.join() === tags.join(), got.join(' '));
  const db = psnr(rgb(v, matrix), rgb(png(space)));
  check(`${file} decoded against the engine's frame`, db >= 40, `${db.toFixed(2)} dB`);
}

// 3. the videos as footage, drawn into an sRGB frame, against the original
for (const [file] of videos) {
  const tsx = path.join(out, `clip-${file.replace('.', '-')}.tsx`);
  fs.writeFileSync(
    tsx,
    `export default (\n  <Composition id="clip" width={1920} height={1080} fps={30} duration={2} background="#000000">\n    <Video id="v" src="media/${file}" x={960} y={540} w={1920} h={1080} />\n  </Composition>\n);\n`,
  );
  const dir = path.join(out, `clip-${file.replace('.', '-')}`);
  run(gpu, ['--source', tsx, '--media', out, '--media-backend', 'ffmpeg', '--from', String(FRAME), '--to', String(FRAME), '--out', dir]);
  const db = psnr(rgb(path.join(dir, `${String(FRAME).padStart(5, '0')}.png`)), ref);
  check(`${file} as footage in an sRGB frame`, db >= 35, `${db.toFixed(2)} dB against the original`);
}

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
