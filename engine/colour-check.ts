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

// 3. the videos as footage, drawn back in their own space, against the frame they were made from: SDR and P3 into an
// sRGB frame, HDR into a frame of its own kind, since an SDR frame tone maps HDR footage (colour.rs tone_map, checked
// by its tests and by 4)
for (const [file, space] of videos) {
  const hdr = space === 'pq' || space === 'hlg';
  const tsx = path.join(out, `clip-${file.replace('.', '-')}.tsx`);
  fs.writeFileSync(
    tsx,
    `export default (\n  <Composition id="clip" width={1920} height={1080} fps={30} duration={2} background="#000000">\n    <Video id="v" src="media/${file}" x={960} y={540} w={1920} h={1080} />\n  </Composition>\n);\n`,
  );
  const dir = path.join(out, `clip-${file.replace('.', '-')}`);
  const colour = hdr ? ['--colour', space] : [];
  run(gpu, ['--source', tsx, '--media', out, '--media-backend', 'ffmpeg', ...colour, '--from', String(FRAME), '--to', String(FRAME), '--out', dir]);
  const db = psnr(rgb(path.join(dir, `${String(FRAME).padStart(5, '0')}.png`)), hdr ? rgb(png(space)) : ref);
  check(`${file} as footage in ${hdr ? `a ${space}` : 'an sRGB'} frame`, db >= 35, `${db.toFixed(2)} dB against the original`);
}

// 4. a PQ film drawn back into an SDR film keeps its whites: it says it peaks at reference white (its MaxCLL, 5), so its
// tone mapping changes nothing and it lands on the sRGB frame it was made from
{
  const dir = path.join(out, 'clip-pq-mp4-sdr');
  run(gpu, [
    '--source',
    path.join(out, 'clip-pq-mp4.tsx'),
    '--media',
    out,
    '--media-backend',
    'ffmpeg',
    '--from',
    String(FRAME),
    '--to',
    String(FRAME),
    '--out',
    dir,
  ]);
  const db = psnr(rgb(path.join(dir, `${String(FRAME).padStart(5, '0')}.png`)), ref);
  check('pq.mp4 back in an sRGB frame', db >= 35, `${db.toFixed(2)} dB against the original`);
}

// 5. a PQ film's content light levels: measured as it is drawn and written into the stream and the index, the same as
// computed here from the engine's own 16-bit frames (each pixel's brightest component in cd/m², its brightest and the
// brightest frame's mean). The film is a PQ clip rising past 4000 cd/m² under an SDR card, so the levels move frame to
// frame.
{
  const clip = path.join(out, 'media', 'light-src.mp4');
  run('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'nullsrc=s=640x360:r=30:d=2,format=yuv420p10le,geq=lum=64+876*(X/W)*(0.4+0.6*N/40):cb=512:cr=512,setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc',
    '-c:v',
    'libx265',
    '-x265-params',
    'log-level=error',
    '-color_primaries',
    'bt2020',
    '-color_trc',
    'smpte2084',
    '-colorspace',
    'bt2020nc',
    clip,
  ]);
  const tsx = path.join(out, 'light.tsx');
  fs.writeFileSync(
    tsx,
    `export default (\n  <Composition id="light" width={640} height={360} fps={30} duration={2} background="#000000">\n    <Video id="v" src="media/light-src.mp4" x={320} y={180} w={640} h={360} />\n    <Rect id="card" x={40} y={40} w={200} h={80} radius={16} fill="#ffffff" />\n  </Composition>\n);\n`,
  );
  const frames = path.join(out, 'light');
  run(gpu, ['--source', tsx, '--media', out, '--media-backend', 'ffmpeg', '--colour', 'pq', '--to', String(FRAME + 10), '--out', frames]);
  const raw = run('ffmpeg', ['-v', 'error', '-i', path.join(frames, '%05d.png'), '-f', 'rawvideo', '-pix_fmt', 'rgb48le', '-']);
  const px = 640 * 360;
  let cll = 0;
  let fall = 0;
  for (let f = 0; f * px * 6 < raw.length; f++) {
    let sum = 0;
    for (let i = 0; i < px; i++) {
      const at = (f * px + i) * 6;
      const n = pqEotf(Math.max(raw.readUInt16LE(at), raw.readUInt16LE(at + 2), raw.readUInt16LE(at + 4)) / 65535);
      cll = Math.max(cll, n);
      sum += n;
    }
    fall = Math.max(fall, sum / px);
  }
  const near = (got: number, want: number) => Math.abs(got - want) <= Math.max(2, want * 0.01);
  for (const [file, codec] of [
    ['light.mp4', 'h265'],
    ['light.mov', 'prores'],
  ] as const) {
    const v = path.join(out, 'media', file);
    run(gpu, [
      '--source',
      tsx,
      '--media',
      out,
      '--media-backend',
      'ffmpeg',
      '--colour',
      'pq',
      '--codec',
      codec,
      '--encoder',
      encoder,
      '--to',
      String(FRAME + 10),
      '--encode',
      v,
    ]);
    const levels = (entries: string, at: string) => {
      const side = JSON.parse(run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', ...entries.split(' '), '-of', 'json', v]).toString());
      const list = (at === 'stream' ? side.streams : side.frames)?.[0]?.side_data_list ?? [];
      const l = list.find((d: { side_data_type: string }) => d.side_data_type === 'Content light level metadata');
      return l ? [l.max_content as number, l.max_average as number] : undefined;
    };
    const index = levels('-show_entries stream_side_data', 'stream');
    const stream = codec === 'h265' ? levels('-read_intervals %+#1 -show_frames -show_entries frame=side_data_list', 'frame') : index;
    const said = `index ${index?.join('/')}, stream ${stream?.join('/')}, the frames ${Math.round(cll)}/${Math.round(fall)} cd/m²`;
    const ok = [index, stream].every((l) => l !== undefined && near(l[0]!, cll) && near(l[1]!, fall));
    check(`${file} MaxCLL/MaxFALL`, ok && cll > 4000, said);
  }
}

// 6. HDR footage in an SDR frame is tone mapped from the peak it says, not clipped: the PQ film of 5 (MaxCLL past 9000
// cd/m²) drawn into an sRGB frame lands on its own PQ frame put through BT.2390's EETF here (colour.rs tone_map, the
// same formula) from that peak, its light brought down under reference white and its darks as they were
{
  const M1 = 0.1593017578125,
    M2 = 78.84375,
    C1 = 0.8359375,
    C2 = 18.8515625,
    C3 = 18.6875;
  const pqInv = (n: number) => {
    const y = Math.min(Math.max(n / 10000, 0), 1) ** M1;
    return ((C1 + C2 * y) / (1 + C3 * y)) ** M2;
  };
  const WHITE = 203;
  const v = path.join(out, 'media', 'light.mp4');
  const said = JSON.parse(
    run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream_side_data=max_content', '-of', 'json', v]).toString(),
  );
  const peak = Math.max(WHITE, said.streams[0].side_data_list.find((d: { max_content?: number }) => d.max_content)?.max_content ?? 1000);
  const top = pqInv(peak),
    maxLum = pqInv(WHITE) / top,
    ks = 1.5 * maxLum - 0.5;
  const toneMap = (m: number) => {
    const e1 = pqInv(Math.min(m, peak)) / top;
    if (e1 <= ks) return 1;
    const t = (e1 - ks) / (1 - ks);
    const e2 = (2 * t ** 3 - 3 * t ** 2 + 1) * ks + (t ** 3 - 2 * t ** 2 + t) * (1 - ks) + (-2 * t ** 3 + 3 * t ** 2) * maxLum;
    return pqEotf(e2 * top) / m;
  };
  const m = to709(BT2020);
  const hdr = rgb(path.join(out, 'light', `${String(FRAME).padStart(5, '0')}.png`));
  const want = new Float64Array(hdr.length);
  for (let i = 0; i < hdr.length; i += 3) {
    const n = [pqEotf(hdr[i]!), pqEotf(hdr[i + 1]!), pqEotf(hdr[i + 2]!)];
    const top = Math.max(...n);
    const k = top > 0 ? toneMap(top) : 1;
    const l = mulv(
      m,
      n.map((x) => (x * k) / WHITE),
    );
    for (let c = 0; c < 3; c++) want[i + c] = srgbEnc(Math.min(Math.max(l[c]!, 0), 1));
  }
  const tsx = path.join(out, 'light-sdr.tsx');
  fs.writeFileSync(
    tsx,
    `export default (\n  <Composition id="light" width={640} height={360} fps={30} duration={2} background="#000000">\n    <Video id="v" src="media/light.mp4" x={320} y={180} w={640} h={360} />\n  </Composition>\n);\n`,
  );
  const dir = path.join(out, 'light-sdr');
  run(gpu, ['--source', tsx, '--media', out, '--media-backend', 'ffmpeg', '--from', String(FRAME), '--to', String(FRAME), '--out', dir]);
  const db = psnr(rgb(path.join(dir, `${String(FRAME).padStart(5, '0')}.png`)), want);
  check(`light.mp4 in an sRGB frame, tone mapped from ${peak} cd/m²`, db >= 35, `${db.toFixed(2)} dB against the EETF of its PQ frame`);
}

// 7. on Apple, AVFoundation decodes the same footage as ffmpeg: every video above, and the PQ film tone mapped from its
// own peak, drawn into the same frames by both backends (docs/decisions/colour.md, backlog 2)
if (process.platform === 'darwin') {
  const clips: [string, string, string][] = [
    ...videos.map(([file, space]): [string, string, string] => [
      `clip-${file.replace('.', '-')}.tsx`,
      file,
      space === 'pq' || space === 'hlg' ? space : 'srgb',
    ]),
    ['light-sdr.tsx', 'light.mp4 tone mapped', 'srgb'],
  ];
  for (const [tsx, what, space] of clips) {
    const frame = (backend: string) => {
      const dir = path.join(out, `${tsx}-${backend}`);
      const colour = space === 'srgb' ? [] : ['--colour', space];
      run(gpu, [
        '--source',
        path.join(out, tsx),
        '--media',
        out,
        '--media-backend',
        backend,
        ...colour,
        '--from',
        String(FRAME),
        '--to',
        String(FRAME),
        '--out',
        dir,
      ]);
      return rgb(path.join(dir, `${String(FRAME).padStart(5, '0')}.png`));
    };
    const db = psnr(frame('avfoundation'), frame('ffmpeg'));
    check(`${what} decoded by AVFoundation`, db >= 40, `${Number.isFinite(db) ? `${db.toFixed(2)} dB` : 'identical'} against ffmpeg's`);
  }
}

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
