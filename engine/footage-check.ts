// Checks the engine's colour on real footage, not only on the clips colour-check.ts makes: a second of Netflix's Sol
// Levante from its HDR10 master (ProRes 4444 XQ, 12-bit, PQ BT.2020) and from its SDR master (ProRes 422 HQ, BT.709),
// and twelve frames of Netflix's El Fuente camera original (10-bit 4:2:0 BT.709). Each is cut from the published file
// and checked against the SHA-256 written here; from them it makes the files people bring (an HDR10 HEVC with its
// light levels, HLG HEVC, Display P3 H.264, 10-bit HEVC and ProRes), with ffmpeg. Then, for each clip:
//
// 1. its tags read as the file says;
// 2. drawn into a frame of its own space (SDR and P3 into sRGB), it lands on ffmpeg's decode of the same frame;
// 3. HDR drawn into an sRGB frame is BT.2390's EETF of that decode, from the peak the clip says (else 1000 cd/m²);
// 4. on macOS and Windows, the platform's decoder draws the same frames as ffmpeg's;
// and the HDR master exported again as PQ HEVC says the light levels its frames have.
//
//   node engine/footage-check.ts [--out <dir>] [--only sol-pq.mov,…] [--backend ffmpeg|native]
//
// Needs moga-gpu built (`cargo build --release --manifest-path engine/Cargo.toml`, or MOGA_GPU), ffmpeg with libx264,
// libx265 and zimg, and ffprobe. The first run downloads about 560 MB, kept in --out (a folder under the system's temporary
// folder unless it says) for the next.
//
// The footage is © Netflix, Inc., licensed under Creative Commons Attribution 4.0 (https://opencontent.netflix.com,
// https://creativecommons.org/licenses/by/4.0/): "Sol Levante" (Netflix with Production I.G) and "El Fuente". It is not
// committed; this script fetches it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { back, pqEotf, psnr, rgb, run, toneMapped } from './colour-formulas.ts';

const here = import.meta.dirname;
const arg = (name: string, d: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1]! : d;
};
const out = path.resolve(arg('--out', path.join(os.tmpdir(), 'moga-footage')));
const only = arg('--only', '').split(',').filter(Boolean);
// the backend the frames of 2, 3 and the export are drawn with: ffmpeg's process, or `native` for a build's own
// (libav where built with it)
const backend = arg('--backend', 'ffmpeg');
const gpu = process.env.MOGA_GPU ?? path.join(here, 'target/release/moga-gpu');
const media = path.join(out, 'media');
fs.mkdirSync(media, { recursive: true });
let failed = 0;
function check(what: string, ok: boolean, said: string) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}: ${said}`);
  if (!ok) failed++;
}

// the published files, and the part of each taken: frames cut without re-encoding (hashed by their packets, which no
// muxer changes) or the first bytes of a raw file
const NETFLIX = 'https://s3.amazonaws.com/download.opencontent.netflix.com';
type Source = { file: string; url: string; sha256: string } & ({ at: number; frames: number } | { bytes: number });
const SOURCES: Source[] = [
  {
    file: 'sol-pq.mov',
    url: `${NETFLIX}/SolLevante/hdr10/SolLevante_HDR10_r2020_ST2084_UHD_24fps_1000nit.mov`,
    at: 110,
    frames: 24,
    sha256: '98ea81a32eabcb902d3ee0e0135902605833cc47e570bc0325f0c06f89bbf714',
  },
  {
    file: 'sol-sdr.mov',
    url: `${NETFLIX}/SolLevante/sdr/SolLevante_SDR_UHD_24fps.mov`,
    at: 110,
    frames: 24,
    sha256: '22d624881b8c6005d1cef6e02116b5689adf2f0d7b894a2f50ab925c91da79d8',
  },
  {
    // the YUV4MPEG header (44 bytes) and twelve frames of 4096×2160 10-bit 4:2:0, each after its 6-byte FRAME line
    file: 'fuente.y4m',
    url: `${NETFLIX}/ElFuente/Netflix_Boat_4096x2160_60fps_10bit_420.y4m`,
    bytes: 44 + 12 * (6 + 4096 * 2160 * 3),
    sha256: 'bfe96c31ab25465b6bbd169bf7295fdd00a0e378334d0eeec445248b1d2a54b1',
  },
];

function hash(s: Source, file: string): string {
  if ('bytes' in s) return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const line = run('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:v', '-c', 'copy', '-f', 'streamhash', '-hash', 'sha256', '-']).toString();
  return line.trim().split('=')[1]!;
}
async function fetchSource(s: Source) {
  const file = path.join(media, s.file);
  const ok = `${file}.ok`;
  if (fs.existsSync(ok) && fs.readFileSync(ok, 'utf8') === s.sha256) return;
  console.log(`fetching ${s.file} from ${s.url}`);
  if ('bytes' in s) {
    const r = await fetch(s.url, { headers: { range: `bytes=0-${s.bytes - 1}` } });
    if (r.status !== 206) throw new Error(`${s.url}: ${r.status} for a range`);
    fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  } else run('ffmpeg', ['-v', 'error', '-y', '-ss', String(s.at), '-i', s.url, '-map', '0:v', '-frames:v', String(s.frames), '-c', 'copy', file]);
  const got = hash(s, file);
  if (got !== s.sha256) throw new Error(`${s.file}: SHA-256 ${got}, not ${s.sha256}: the published file changed`);
  fs.writeFileSync(ok, s.sha256);
}

type Space = 'srgb' | 'p3' | 'pq' | 'hlg';
type Clip = {
  file: string;
  /** what it stands for */
  what: string;
  space: Space;
  /** color_primaries, color_transfer, color_space, pix_fmt as ffprobe says them */
  tags: [string, string, string, string];
  matrix: 'bt709' | 'bt2020';
  fps: number;
  /** the frame checked */
  frame: number;
  /** how it is made from a source: that source and ffmpeg's output arguments */
  from?: [string, string[]];
};
const x265 = (params: string) => ['-c:v', 'libx265', '-preset', 'fast', '-crf', '12', '-x265-params', `log-level=error:${params}`, '-tag:v', 'hvc1'];
const tagged = (p: string, t: string, m: string) => ['-color_primaries', p, '-color_trc', t, '-colorspace', m, '-color_range', 'tv'];
// MaxCLL / MaxFALL of sol-pq.mov's 24 frames: worked out by lightLevels below on first use, then written into the HDR10
// file's metadata, so the file says what it holds
let solLight: [number, number] | undefined;
const CLIPS: Clip[] = [
  {
    file: 'sol-pq.mov',
    what: 'HDR10 master, ProRes 4444 XQ 12-bit, no light levels',
    space: 'pq',
    tags: ['bt2020', 'smpte2084', 'bt2020nc', 'yuv444p12le'],
    matrix: 'bt2020',
    fps: 24,
    frame: 12,
  },
  {
    file: 'sol-sdr.mov',
    what: 'SDR master, ProRes 422 HQ 10-bit',
    space: 'srgb',
    tags: ['bt709', 'bt709', 'bt709', 'yuv422p10le'],
    matrix: 'bt709',
    fps: 24,
    frame: 12,
  },
  {
    file: 'sol-hdr10.mp4',
    what: 'HDR10 HEVC with mastering display and light levels',
    space: 'pq',
    tags: ['bt2020', 'smpte2084', 'bt2020nc', 'yuv420p10le'],
    matrix: 'bt2020',
    fps: 24,
    frame: 12,
    from: [
      'sol-pq.mov',
      [
        '-pix_fmt',
        'yuv420p10le',
        ...tagged('bt2020', 'smpte2084', 'bt2020nc'),
        // filled in once the levels are known (sol-light)
        ...x265('hdr10=1:repeat-headers=1:master-display=G(13250,34500)B(7500,3000)R(34000,16000)WP(15635,16450)L(10000000,1):max-cll=@CLL'),
      ],
    ],
  },
  {
    file: 'sol-hlg.mp4',
    what: 'HLG HEVC, converted from the HDR10 master',
    space: 'hlg',
    tags: ['bt2020', 'arib-std-b67', 'bt2020nc', 'yuv420p10le'],
    matrix: 'bt2020',
    fps: 24,
    frame: 12,
    from: [
      'sol-pq.mov',
      [
        '-vf',
        'zscale=tin=smpte2084:min=bt2020nc:pin=bt2020:rin=limited:t=arib-std-b67:m=bt2020nc:p=bt2020:r=limited:npl=1000,format=yuv420p10le',
        ...tagged('bt2020', 'arib-std-b67', 'bt2020nc'),
        ...x265('repeat-headers=1'),
      ],
    ],
  },
  {
    file: 'sol-p3.mp4',
    what: 'Display P3 H.264 (as a Mac screen recording), from the SDR master',
    space: 'p3',
    tags: ['smpte432', 'bt709', 'bt709', 'yuv420p'],
    matrix: 'bt709',
    fps: 24,
    frame: 12,
    from: [
      'sol-sdr.mov',
      [
        '-vf',
        'zscale=tin=iec61966-2-1:min=bt709:pin=bt709:rin=limited:t=iec61966-2-1:m=bt709:p=smpte432:r=limited,format=yuv420p',
        ...tagged('smpte432', 'bt709', 'bt709'),
        '-c:v',
        'libx264',
        '-crf',
        '10',
      ],
    ],
  },
  {
    file: 'fuente-hevc.mp4',
    what: 'camera original as 10-bit HEVC',
    space: 'srgb',
    tags: ['bt709', 'bt709', 'bt709', 'yuv420p10le'],
    matrix: 'bt709',
    fps: 60,
    frame: 6,
    from: ['fuente.y4m', [...tagged('bt709', 'bt709', 'bt709'), ...x265('repeat-headers=1')]],
  },
  {
    file: 'fuente-prores.mov',
    what: 'camera original as ProRes 422 HQ',
    space: 'srgb',
    tags: ['bt709', 'bt709', 'bt709', 'yuv422p10le'],
    matrix: 'bt709',
    fps: 60,
    frame: 6,
    from: ['fuente.y4m', ['-pix_fmt', 'yuv422p10le', ...tagged('bt709', 'bt709', 'bt709'), '-c:v', 'prores_ks', '-profile:v', '3']],
  },
];

const probe = (file: string, entries: string) =>
  JSON.parse(run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', ...entries.split(' '), '-of', 'json', file]).toString());

/** MaxCLL and MaxFALL (cd/m²) of PQ frames: each pixel's brightest component, the brightest of all and the brightest frame's mean. */
function lightLevels(input: string[]): [number, number] {
  const size = probe(input.at(-1)!.replace('%05d', '00000'), '-show_entries stream=width,height').streams[0];
  const px = size.width * size.height;
  const table = Array.from({ length: 65536 }, (_, i) => pqEotf(i / 65535));
  let cll = 0;
  let fall = 0;
  // through a file, a frame at a time: a second of 4K is over a gigabyte as 16-bit RGB
  const tmp = path.join(out, 'levels.rgb48');
  run('ffmpeg', [
    '-v',
    'error',
    '-y',
    ...input,
    '-vf',
    'scale=in_color_matrix=bt2020:in_range=tv:flags=accurate_rnd+full_chroma_int',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgb48le',
    tmp,
  ]);
  const fd = fs.openSync(tmp, 'r');
  const raw = Buffer.alloc(px * 6);
  while (fs.readSync(fd, raw, 0, raw.length, null) === raw.length) {
    let sum = 0;
    for (let at = 0; at < raw.length; at += 6) {
      const n = table[Math.max(raw.readUInt16LE(at), raw.readUInt16LE(at + 2), raw.readUInt16LE(at + 4))]!;
      if (n > cll) cll = n;
      sum += n;
    }
    fall = Math.max(fall, sum / px);
  }
  fs.closeSync(fd);
  fs.rmSync(tmp);
  return [Math.round(cll), Math.round(fall)];
}

function make(c: Clip) {
  const file = path.join(media, c.file);
  const [from, args] = c.from!;
  const ok = `${file}.ok`;
  const recipe = JSON.stringify([from, args, fs.readFileSync(path.join(media, `${from}.ok`), 'utf8')]);
  if (fs.existsSync(ok) && fs.readFileSync(ok, 'utf8') === recipe) return;
  console.log(`making ${c.file} from ${from}`);
  const filled = args.map((a) => a.replace('@CLL', () => (solLight ??= lightLevels(['-i', path.join(media, 'sol-pq.mov')])).join(',')));
  run('ffmpeg', ['-v', 'error', '-y', '-i', path.join(media, from), ...filled, file]);
  fs.writeFileSync(ok, recipe);
}

/** The peak a PQ clip says it reaches (its MaxCLL, else its mastering display's), as the engine reads it: 1000 cd/m² if neither. */
function saidPeak(file: string): number {
  const side = [
    ...(probe(file, '-show_entries stream_side_data').streams[0].side_data_list ?? []),
    ...(probe(file, '-read_intervals %+#1 -show_frames -show_entries frame=side_data_list').frames?.[0]?.side_data_list ?? []),
  ];
  const cll = side.find((d: { max_content?: number }) => d.max_content)?.max_content;
  const mastering = side.find((d: { max_luminance?: string }) => d.max_luminance)?.max_luminance;
  // ffprobe gives the mastering peak as a fraction, "10000000/10000"
  if (cll) return cll as number;
  if (!mastering) return 1000;
  const [a, b = '1'] = String(mastering).split('/');
  return Number(a) / Number(b);
}

/** The clip drawn by the engine into a frame `space`, its size, at `c.frame`; RGB 0 to 1. */
function draw(c: Clip, space: Space, backend: string): Float64Array {
  const { width, height } = probe(path.join(media, c.file), '-show_entries stream=width,height').streams[0];
  const name = `${c.file.replace('.', '-')}`;
  const tsx = path.join(out, `${name}.tsx`);
  fs.writeFileSync(
    tsx,
    `export default (\n  <Composition id="clip" width={${width}} height={${height}} fps={${c.fps}} duration={1} background="#000000">\n    <Video id="v" src="media/${c.file}" x={${width / 2}} y={${height / 2}} w={${width}} h={${height}} />\n  </Composition>\n);\n`,
  );
  const dir = path.join(out, `${name}-${space}-${backend}`);
  fs.rmSync(dir, { recursive: true, force: true });
  const colour = space === 'srgb' ? [] : ['--colour', space];
  const f = String(c.frame);
  run(gpu, ['--source', tsx, '--media', out, '--media-backend', backend, ...colour, '--from', f, '--to', f, '--out', dir]);
  return rgb(path.join(dir, `${f.padStart(5, '0')}.png`));
}

for (const s of SOURCES) if (!only.length || only.some((o) => CLIPS.find((c) => c.file === o)?.from?.[0] === s.file || o === s.file)) await fetchSource(s);
const platform =
  backend === 'native' ? undefined : process.platform === 'darwin' ? 'avfoundation' : process.platform === 'win32' ? 'mediafoundation' : undefined;
for (const c of CLIPS) {
  if (only.length && !only.includes(c.file)) continue;
  if (c.from) make(c);
  const file = path.join(media, c.file);
  console.log(`-- ${c.file}: ${c.what}`);
  // 1
  const p = probe(file, '-show_entries stream=color_primaries,color_transfer,color_space,pix_fmt').streams[0];
  const got = [p.color_primaries, p.color_transfer, p.color_space, p.pix_fmt];
  check(`${c.file} tags`, got.join() === c.tags.join(), got.join(' '));
  // 2
  const decoded = rgb(file, c.matrix, c.frame);
  const own: Space = c.space === 'p3' ? 'srgb' : c.space;
  const engine = draw(c, own, backend);
  let want = decoded;
  if (c.space === 'p3') {
    want = new Float64Array(decoded.length);
    for (let i = 0; i < decoded.length; i += 3) want.set(back('p3', [decoded[i]!, decoded[i + 1]!, decoded[i + 2]!]), i);
  }
  const db = psnr(engine, want);
  check(
    `${c.file} in ${own === 'srgb' ? 'an sRGB' : `a ${own}`} frame`,
    db >= 35,
    `${db.toFixed(2)} dB against ffmpeg's decode${c.space === 'p3' ? ', in sRGB by the formulas' : ''}`,
  );
  // 3
  if (c.space === 'pq' || c.space === 'hlg') {
    const peak = c.space === 'pq' ? saidPeak(file) : 1000;
    const sdr = draw(c, 'srgb', backend);
    const db = psnr(sdr, toneMapped(c.space, decoded, peak));
    check(`${c.file} in an sRGB frame, tone mapped from ${peak} cd/m²`, db >= 35, `${db.toFixed(2)} dB against the EETF of ffmpeg's decode`);
    if (c.file === 'sol-pq.mov') {
      const grade = rgb(path.join(media, 'sol-sdr.mov'), 'bt709', c.frame);
      console.log(`info ${c.file} tone mapped, against Netflix's own SDR grade of the frame: ${psnr(sdr, grade).toFixed(2)} dB`);
    }
  }
  // 4
  if (platform) {
    const theirs = draw(c, own, platform);
    const db = psnr(theirs, engine);
    check(`${c.file} decoded by ${platform}`, db >= 40, `${Number.isFinite(db) ? `${db.toFixed(2)} dB` : 'identical'} against ${backend}'s`);
    console.log(`info ${c.file} by ${platform}, against ffmpeg's own decode: ${psnr(theirs, want).toFixed(2)} dB`);
  }
}

// the HDR master exported as PQ HEVC: the light levels written are those of the frames it drew
if (!only.length || only.includes('sol-pq.mov')) {
  const tsx = path.join(out, 'sol-pq-mov.tsx');
  const v = path.join(out, 'sol-export.mp4');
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
    'h265',
    '--encoder',
    'ffmpeg',
    '--to',
    '11',
    '--encode',
    v,
  ]);
  // against the frames it draws, before they are encoded (4:2:0 and its upsampling move the brightest pixels)
  const frames = path.join(out, 'sol-export');
  fs.rmSync(frames, { recursive: true, force: true });
  run(gpu, ['--source', tsx, '--media', out, '--media-backend', backend, '--colour', 'pq', '--to', '11', '--out', frames]);
  const [cll, fall] = lightLevels(['-i', path.join(frames, '%05d.png')]);
  const l = probe(v, '-show_entries stream_side_data').streams[0].side_data_list?.find((d: { max_content?: number }) => d.max_content);
  const near = (got: number, want: number) => Math.abs(got - want) <= Math.max(2, want * 0.01);
  check(
    'sol-pq.mov exported as PQ HEVC: MaxCLL/MaxFALL',
    !!l && near(l.max_content, cll) && near(l.max_average, fall),
    `says ${l?.max_content}/${l?.max_average}, its frames ${cll}/${fall} cd/m²`,
  );
}

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}
