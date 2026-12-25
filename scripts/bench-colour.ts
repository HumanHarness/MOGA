// The engine's speed in each colour space (docs/decisions/colour.md): for each output space (sRGB, Display P3, PQ, HLG),
// codec and frame size, how fast `film.tsx` exports, how fast that file then draws as footage into an sRGB film (decode,
// conversion to the working space and, for HDR, tone mapping), the most memory either takes, and how close the file
// decodes to the engine's own frame. Runs interleave the cases, so drift and warm caches favour none. Median and range
// of --runs; a run that fails is counted, never timed.
//
//   node scripts/bench-colour.ts [--runs 3] [--frames 60] [--sizes 1080,2160] [--spaces srgb,p3,pq,hlg]
//        [--codecs h264,h265,prores] [--encoder auto|ffmpeg|hardware] [--backend native|ffmpeg|…] [--out <file.json>]
//
// Writes bench/colour/<machine>.json (or --out) and prints a table. Needs moga-gpu built (`cargo build --release
// --manifest-path engine/Cargo.toml`, or MOGA_GPU), ffmpeg and ffprobe.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { psnr, rgb, run } from '../engine/colour-formulas.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (name: string, d: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1]! : d;
};
const runs = Number(arg('runs', '3'));
const frames = Number(arg('frames', '60'));
const sizes = arg('sizes', '1080,2160').split(',').map(Number);
const spaces = arg('spaces', 'srgb,p3,pq,hlg').split(',');
const codecs = arg('codecs', 'h264,h265,prores').split(',');
const encoder = arg('encoder', 'auto');
const backend = arg('backend', 'native');
const machine = os.hostname().split('.')[0]!.toLowerCase();
const outFile = path.resolve(arg('out', path.join(REPO, 'bench/colour', `${machine}.json`)));
const gpu = process.env.MOGA_GPU ?? path.join(REPO, 'engine/target/release/moga-gpu' + (process.platform === 'win32' ? '.exe' : ''));
// on the repo's drive: the films import engine/library by a relative path, and on Windows a temporary folder on
// another drive has none (path.relative gives D:/…, which the engine refuses as an import)
const tmp = path.parse(os.tmpdir()).root === path.parse(REPO).root ? os.tmpdir() : path.join(REPO, 'out');
fs.mkdirSync(tmp, { recursive: true });
const work = fs.mkdtempSync(path.join(tmp, 'moga-bench-colour-'));

// film.tsx at each size: its elements in a component scaled from the top left corner, so 4K draws the same picture
const film = path.join(REPO, 'engine/fixture/source/film.tsx');
function filmAt(height: number): string {
  let s = fs.readFileSync(film, 'utf8');
  const k = height / 1080;
  const lib = path.relative(work, path.join(REPO, 'engine/library')).split(path.sep).join('/');
  s = s.replaceAll("'../../library/", `'${lib}/`).replace('width={1920} height={1080}', `width={${1920 * k}} height={${1080 * k}}`);
  const head = s.indexOf('export default');
  const open = s.indexOf('>', s.indexOf('<Composition')) + 1;
  const close = s.lastIndexOf('</Composition>');
  const part = `film-${height}-elements.tsx`;
  fs.writeFileSync(path.join(work, part), `${s.slice(0, head)}export default () => (\n<Group id="root">${s.slice(open, close)}</Group>\n);\n`);
  s = `import Elements from './${part}';\n${s.slice(head, open)}\n<Elements id="scaled" x={0} y={0} scale={${k}} />\n${s.slice(close)}`;
  const file = path.join(work, `film-${height}.tsx`);
  fs.writeFileSync(file, s);
  return file;
}

/** Every process this one started, and the memory they hold now (MB). */
function treeMemory(root: number): number {
  let rows: number[][];
  if (process.platform === 'win32') {
    const ps = run('powershell', [
      '-NoProfile',
      '-Command',
      'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $([math]::Round($_.WorkingSetSize / 1024))" }',
    ]);
    rows = ps
      .toString()
      .trim()
      .split(/\r?\n/)
      .map((l) => l.trim().split(/\s+/).map(Number));
  } else
    rows = run('ps', ['-A', '-o', 'pid=,ppid=,rss='])
      .toString()
      .trim()
      .split('\n')
      .map((l) => l.trim().split(/\s+/).map(Number));
  const mine = new Set([root]);
  for (let grew = true; grew;) {
    grew = false;
    for (const [pid, ppid] of rows)
      if (mine.has(ppid!) && !mine.has(pid!)) {
        mine.add(pid!);
        grew = true;
      }
  }
  return rows.filter(([p]) => mine.has(p!)).reduce((s, r) => s + r[2]!, 0) / 1024;
}

/** Runs moga-gpu, sampling the memory of it and its children (ffmpeg) until it ends. */
function measured(args: string[]): Promise<{ ok: boolean; out: string; err: string; peakMB: number }> {
  return new Promise((resolve) => {
    const child = spawn(gpu, args);
    let out = '';
    let err = '';
    let peakMB = 0;
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    const every = process.platform === 'win32' ? 1000 : 100;
    const timer = setInterval(() => {
      try {
        peakMB = Math.max(peakMB, treeMemory(child.pid!));
      } catch {}
    }, every);
    child.on('close', (code) => {
      clearInterval(timer);
      resolve({ ok: code === 0, out, err, peakMB });
    });
  });
}

type Case = { size: number; space: string; codec: string };
const cases: Case[] = [];
for (const size of sizes)
  for (const space of spaces)
    for (const codec of codecs) {
      // HDR leaves as 10-bit HEVC or ProRes only (engine/src/encode)
      if ((space === 'pq' || space === 'hlg') && codec === 'h264') continue;
      cases.push({ size, space, codec });
    }
const name = (c: Case) => `${c.size}p ${c.space} ${c.codec}`;
const fileOf = (c: Case) => path.join(work, 'media', `${c.size}-${c.space}-${c.codec}.${c.codec === 'prores' ? 'mov' : 'mp4'}`);
fs.mkdirSync(path.join(work, 'media'));
const films = new Map(sizes.map((s) => [s, filmAt(s)]));
const last = String(frames - 1);

type Sample = { fps: number; peakMB: number };
const results = new Map<string, { export: Sample[]; footage: Sample[]; errors: string[]; encoder?: string; bytes?: number }>();
for (const c of cases) results.set(name(c), { export: [], footage: [], errors: [] });

for (let r = 0; r < runs; r++)
  for (const c of cases) {
    const res = results.get(name(c))!;
    const v = fileOf(c);
    // export
    const colour = c.space === 'srgb' ? [] : ['--colour', c.space];
    const e = await measured(['--source', films.get(c.size)!, ...colour, '--codec', c.codec, '--encoder', encoder, '--to', last, '--encode', v, '--json']);
    const said = e.ok ? JSON.parse(e.out.trim().split('\n').at(-1)!) : undefined;
    if (!said || said.summary.frames !== frames) {
      res.errors.push(`export: ${e.err.trim().split('\n').at(-1) || e.out.trim().slice(0, 300) || `${said?.summary.frames} frames`}`);
      continue;
    }
    res.export.push({ fps: said.framesPerSecond, peakMB: e.peakMB });
    res.encoder = said.summary.encoder;
    res.bytes = said.summary.bytes;
    // the file as footage, filling an sRGB film of its size, exported as H.264 by the same encoder
    const { width, height } = JSON.parse(
      run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', v]).toString(),
    ).streams[0];
    const tsx = path.join(work, `footage-${path.basename(v)}.tsx`);
    fs.writeFileSync(
      tsx,
      `export default (\n  <Composition id="footage" width={${width}} height={${height}} fps={30} duration={${frames / 30}} background="#000000">\n    <Video id="v" src="media/${path.basename(v)}" x={${width / 2}} y={${height / 2}} w={${width}} h={${height}} />\n  </Composition>\n);\n`,
    );
    const f = await measured([
      '--source',
      tsx,
      '--media',
      work,
      '--media-backend',
      backend,
      '--codec',
      'h264',
      '--encoder',
      encoder,
      '--to',
      last,
      '--encode',
      path.join(work, 'footage.mp4'),
      '--json',
    ]);
    const got = f.ok ? JSON.parse(f.out.trim().split('\n').at(-1)!) : undefined;
    if (!got || got.summary.frames !== frames) {
      res.errors.push(`footage: ${f.err.trim().split('\n').at(-1) || f.out.trim().slice(0, 300) || `${got?.summary.frames} frames`}`);
      continue;
    }
    res.footage.push({ fps: got.framesPerSecond, peakMB: f.peakMB });
    console.log(`run ${r + 1}/${runs} ${name(c)}: export ${said.framesPerSecond.toFixed(1)} fps, footage ${got.framesPerSecond.toFixed(1)} fps`);
  }

// how close each file decodes to the engine's own frame of it (once: it does not change between runs)
const quality = new Map<string, number>();
const AT = Math.min(30, frames - 1);
for (const c of cases) {
  const v = fileOf(c);
  if (!fs.existsSync(v)) continue;
  const dir = path.join(work, `frame-${c.size}-${c.space}`);
  if (!fs.existsSync(dir)) {
    const colour = c.space === 'srgb' ? [] : ['--colour', c.space];
    run(gpu, ['--source', films.get(c.size)!, ...colour, '--from', String(AT), '--to', String(AT), '--out', dir]);
  }
  const matrix = c.space === 'pq' || c.space === 'hlg' ? 'bt2020' : 'bt709';
  quality.set(name(c), psnr(rgb(v, matrix, AT), rgb(path.join(dir, `${String(AT).padStart(5, '0')}.png`))));
}

const stat = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return { median: s[Math.floor(s.length / 2)] ?? NaN, min: s[0] ?? NaN, max: s.at(-1) ?? NaN };
};
let adapter = '';
try {
  adapter = JSON.parse(run(gpu, ['--source', films.get(sizes[0]!)!, '--from', '0', '--to', '0', '--out', path.join(work, 'probe'), '--json']).toString())
    .adapter.name;
} catch {}
const report = {
  machine,
  date: new Date().toISOString(),
  commit: run('git', ['-C', REPO, 'rev-parse', '--short', 'HEAD']).toString().trim(),
  platform: `${process.platform} ${os.release()} ${os.arch()}`,
  cpu: `${os.cpus()[0]?.model} × ${os.cpus().length}`,
  memoryGB: Math.round(os.totalmem() / 2 ** 30),
  adapter,
  ffmpeg: run('ffmpeg', ['-version']).toString().split('\n')[0],
  settings: { runs, frames, encoder, backend },
  cases: cases.map((c) => {
    const r = results.get(name(c))!;
    return {
      ...c,
      encoder: r.encoder,
      bytes: r.bytes,
      exportFps: stat(r.export.map((s) => s.fps)),
      exportPeakMB: Math.round(Math.max(0, ...r.export.map((s) => s.peakMB))),
      footageFps: stat(r.footage.map((s) => s.fps)),
      footagePeakMB: Math.round(Math.max(0, ...r.footage.map((s) => s.peakMB))),
      psnr: quality.get(name(c)),
      errors: r.errors,
    };
  }),
};
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`);

const f1 = (s: { median: number; min: number; max: number }) =>
  Number.isNaN(s.median) ? '–' : `${s.median.toFixed(1)} (${s.min.toFixed(1)}–${s.max.toFixed(1)})`;
console.log(`\n${machine}: ${report.cpu}, ${adapter}, ${runs} runs of ${frames} frames, encoder ${encoder}, footage by ${backend}`);
console.log('| case | encoder | export fps | export MB | footage fps | footage MB | PSNR | errors |');
console.log('| --- | --- | --- | --- | --- | --- | --- | --- |');
for (const c of report.cases)
  console.log(
    `| ${c.size}p ${c.space} ${c.codec} | ${c.encoder ?? '–'} | ${f1(c.exportFps)} | ${c.exportPeakMB} | ${f1(c.footageFps)} | ${c.footagePeakMB} | ${c.psnr?.toFixed(1) ?? '–'} dB | ${c.errors.length} |`,
  );
console.log(`\nwrote ${path.relative(REPO, outFile)}`);
fs.rmSync(work, { recursive: true, force: true });
if (report.cases.some((c) => c.errors.length)) process.exit(1);
