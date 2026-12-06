// Bench (macOS): baking a stretch of film as video segments with the Mac's own hardware, end to end.
//   1. capture: snap-many.swift paints the stretch in several WKWebViews at once, in one process or one per process,
//      waiting 2 animation frames before each snapshot or none; frames a second for each
//   2. encode: the frames of the 4-view run as one-second-GOP segments with VideoToolbox (h264_videotoolbox,
//      hevc_videotoolbox) at a few bitrates, and with libx264 4:4:4 as the reference; encode frames a second and size
//   3. quality: PSNR of every encoded frame against the captured one (mean and worst)
//   4. play: decoding each segment with VideoToolbox (frames a second), and the time to show one frame at 15 places
//      (a scrub's seek)
//   node bench/bake-mac/run.ts [--project examples/sample] [--composition moga-promo] [--from 42] [--to 46] [--views 1,4]
//     [--procs 1,2,4,8] [--settle 2,0] [--place visible,offscreen,transparent,behind] [--capture-only]
// Needs ffmpeg with VideoToolbox (Homebrew's has it). Prints and writes out/bake-mac-<time>.json in the repo.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createContext } from '../../ops/context.ts';
import { createStageHandler, listen } from '../../ops/stage-server.ts';

const REPO = path.resolve(import.meta.dirname, '../..');
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1]! : d;
};
// a copy: opening a project may bring its files up to date, and the bench never changes the repo
const project = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bake-mac-project-'));
fs.cpSync(path.resolve(REPO, arg('project', 'examples/sample')), project, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const composition = arg('composition', 'moga-promo');
const ctx = createContext(project);
const c = ctx.project.compiled({ composition });
const { width: W, height: H, fps } = c.meta;
const first = Math.round(Number(arg('from', '42')) * fps);
const last = Math.round(Number(arg('to', '46')) * fps) - 1;
const viewsList = arg('views', '1,4').split(',').map(Number);
const server = await listen(createStageHandler(ctx.project));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html?composition=${encodeURIComponent(composition)}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bake-mac-'));
// built once, so no run pays (or is measured with) the compiler
const snapBin = path.join(tmp, 'snap-many');
execFileSync('swiftc', ['-O', path.join(import.meta.dirname, 'snap-many.swift'), '-o', snapBin], { stdio: 'inherit' });
const result: Record<string, unknown> = {
  machine: `${os.cpus()[0]?.model} · ${os.cpus().length} cores · macOS ${os.release()}`,
  composition,
  stretch: `${first}–${last} (${last - first + 1} frames at ${fps} fps)`,
};
const ms = (t0: number) => Date.now() - t0;
const ff = (args: string[]) => spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });

// 1. capture: several views in one process (they share its main thread), or one view per process
const procs = arg('procs', '1,2,4,8').split(',').map(Number);
const settles = arg('settle', '2,0').split(',').map(Number);
const capture: unknown[] = [];
let framesDir = '';
/** How a run's frames compare with the first run's (2 animation frames waited, one view): identical frames and the
 * largest difference of one channel; then the run's frames are deleted (each is 8 MB). */
function against(out: string) {
  if (!framesDir || out === framesDir) return {};
  let same = 0,
    worst = 0;
  for (let k = first; k <= last; k++) {
    const a = fs.readFileSync(path.join(framesDir, `${k}.rgba`)),
      b = fs.readFileSync(path.join(out, `${k}.rgba`));
    if (a.equals(b)) same++;
    else
      for (let i = 0; i < a.length; i += 4) worst = Math.max(worst, Math.abs(a[i]! - b[i]!), Math.abs(a[i + 1]! - b[i + 1]!), Math.abs(a[i + 2]! - b[i + 2]!));
  }
  fs.rmSync(out, { recursive: true, force: true });
  return { identicalToFirst: `${same}/${last - first + 1}`, worstChannelDiff: worst };
}
/** The capture's cost, sampled every 250 ms with ps while it runs: the processes it adds (each swift capture process,
 * WebKit's web content, GPU and networking processes started for it), as resident memory (peak of the sum) and CPU
 * (seconds of CPU time used over the wall time: cores busy, of os.cpus().length). */
function sampler() {
  const before = new Set(psRows().map((r) => r.pid));
  let peakMB = 0;
  const cpuAt = new Map<number, number>();
  const t0 = Date.now();
  const look = () => {
    const rows = psRows().filter((r) => !before.has(r.pid) && /snap-many|WebKit|WebContent/.test(r.cmd));
    peakMB = Math.max(
      peakMB,
      rows.reduce((a, r) => a + r.rssMB, 0),
    );
    for (const r of rows) cpuAt.set(r.pid, Math.max(cpuAt.get(r.pid) ?? 0, r.cpuS));
  };
  const timer = setInterval(look, 250);
  return () => {
    clearInterval(timer);
    const wall = (Date.now() - t0) / 1000;
    const cpu = [...cpuAt.values()].reduce((a, b) => a + b, 0);
    return { peakMB: Math.round(peakMB), coresBusy: +(cpu / wall).toFixed(2), of: os.cpus().length };
  };
}
function psRows() {
  const out = execFileSync('ps', ['-axo', 'pid=,rss=,time=,command='], { encoding: 'utf8', maxBuffer: 1 << 24 });
  return out
    .split('\n')
    .map((l) => /^\s*(\d+)\s+(\d+)\s+(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)\s+(.*)$/.exec(l))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({
      pid: Number(m[1]),
      rssMB: Number(m[2]) / 1024,
      cpuS: Number(m[3] ?? 0) * 86400 + Number(m[4] ?? 0) * 3600 + Number(m[5]) * 60 + Number(m[6]),
      cmd: m[7]!,
    }));
}
type Summary = { frames: number; markerOk: number; startAt: number; endAt: number; fps: number };
async function snap(views: number, out: string, offset: number, stride: number, settle: number, place: string): Promise<Summary> {
  // spawned, not spawnSync: the stage server the views load from runs in this process
  const child = spawn(snapBin, [url, String(W), String(H), String(views), String(first), String(last), out, String(offset), String(stride)], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, SETTLE_RAF: String(settle), PLACE: place },
  });
  let stdout = '';
  child.stdout.on('data', (d: Buffer) => (stdout += d));
  await new Promise((ok) => child.on('exit', ok));
  return JSON.parse(stdout.trim().split('\n').at(-1)!);
}
// where the windows are: a bake must not show them, and WebKit stops painting a view it thinks nobody sees
const places = arg('place', 'visible').split(',');
for (const place of places) {
  for (const settle of settles) {
    for (const views of viewsList) {
      const out = path.join(tmp, `${place}-v${views}-s${settle}`);
      const stop = sampler();
      const s = await snap(views, out, 0, 1, settle, place);
      const cost = stop();
      if (!framesDir) framesDir = out;
      const cmp = against(out);
      capture.push({ mode: 'views in one process', place, settle, ...s, ...cmp, ...cost });
      console.log(
        `capture, ${place}, ${views} views in one process, settle ${settle}: ${s.fps.toFixed(1)} fps (${(s.fps / fps).toFixed(2)}× real time), markers ${s.markerOk}/${s.frames}`,
        { ...cmp, ...cost },
      );
    }
    for (const p of procs) {
      const out = path.join(tmp, `${place}-p${p}-s${settle}`);
      const stop = sampler();
      const all = await Promise.all(Array.from({ length: p }, (_, i) => snap(1, out, i, p, settle, place)));
      const cost = stop();
      const frames = all.reduce((a, s) => a + s.frames, 0);
      const wall = Math.max(...all.map((s) => s.endAt)) - Math.min(...all.map((s) => s.startAt));
      const s = { frames, markerOk: all.reduce((a, s) => a + s.markerOk, 0), fps: frames / (wall / 1000) };
      const cmp = against(out);
      capture.push({ mode: 'one view per process', place, processes: p, settle, ...s, ...cmp, ...cost });
      console.log(
        `capture, ${place}, ${p} processes, settle ${settle}: ${s.fps.toFixed(1)} fps (${(s.fps / fps).toFixed(2)}× real time), markers ${s.markerOk}/${s.frames}`,
        { ...cmp, ...cost },
      );
    }
  }
}
result.capture = capture;
server.close();
if (process.argv.includes('--capture-only')) {
  fs.mkdirSync(path.join(REPO, 'out'), { recursive: true });
  fs.writeFileSync(path.join(REPO, 'out', `bake-mac-capture-${Date.now()}.json`), JSON.stringify(result, null, 2));
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
}

// the captured frames as one raw stream, in order
const n = last - first + 1;
const raw = path.join(tmp, 'frames.rgba');
const fd = fs.openSync(raw, 'w');
const probe = fs.readFileSync(path.join(framesDir, `${first}.rgba`));
const pw = W,
  ph = Math.round(probe.length / 4 / W);
for (let k = first; k <= last; k++) fs.writeSync(fd, fs.readFileSync(path.join(framesDir, `${k}.rgba`)));
fs.closeSync(fd);
const input = ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${pw}x${ph}`, '-framerate', String(fps), '-i', raw];
result.encoders = {
  h264: execFileSync('ffmpeg', ['-hide_banner', '-h', 'encoder=h264_videotoolbox'], { encoding: 'utf8' }).match(/Supported pixel formats:.*$/m)?.[0],
  hevc: execFileSync('ffmpeg', ['-hide_banner', '-h', 'encoder=hevc_videotoolbox'], { encoding: 'utf8' }).match(/Supported pixel formats:.*$/m)?.[0],
};

// 2–4. encode, quality, play
type Variant = { name: string; args: string[] };
const variants: Variant[] = [];
for (const mbit of [10, 20, 40]) {
  variants.push({ name: `h264-vt-420-${mbit}M`, args: ['-c:v', 'h264_videotoolbox', '-b:v', `${mbit}M`, '-pix_fmt', 'nv12'] });
  variants.push({ name: `hevc-vt-420-${mbit}M`, args: ['-c:v', 'hevc_videotoolbox', '-b:v', `${mbit}M`, '-pix_fmt', 'nv12', '-tag:v', 'hvc1'] });
}
// 4:4:4 in hardware, where the encoder takes it (it may refuse: then the row says so)
variants.push({ name: 'hevc-vt-444-40M', args: ['-c:v', 'hevc_videotoolbox', '-b:v', '40M', '-pix_fmt', 'yuv444p', '-tag:v', 'hvc1'] });
variants.push({ name: 'hevc-vt-bgra-40M', args: ['-c:v', 'hevc_videotoolbox', '-b:v', '40M', '-pix_fmt', 'bgra', '-tag:v', 'hvc1'] });
variants.push({ name: 'x264-444-crf10 (software reference)', args: ['-c:v', 'libx264', '-crf', '10', '-preset', 'fast', '-pix_fmt', 'yuv444p'] });

const rows: Record<string, unknown>[] = [];
for (const v of variants) {
  const out = path.join(tmp, v.name.replace(/[^\w-]/g, '_') + '.mp4');
  let t0 = Date.now();
  const e = ff([...input, ...v.args, '-g', String(fps), out]);
  const encMs = ms(t0);
  if (e.status !== 0 || !fs.existsSync(out)) {
    rows.push({ name: v.name, error: e.stderr.trim().split('\n').at(-1) });
    console.log(v.name, 'failed:', e.stderr.trim().split('\n').at(-1));
    continue;
  }
  const log = path.join(tmp, 'psnr.log');
  ff(['-i', out, ...input, '-lavfi', `[0:v]format=rgb24[a];[1:v]format=rgb24[b];[a][b]psnr=stats_file=${log}`, '-f', 'null', '-']);
  const ps = [...fs.readFileSync(log, 'utf8').matchAll(/psnr_avg:(\S+)/g)].map((m) => (m[1] === 'inf' ? 99 : Number(m[1])));
  t0 = Date.now();
  ff(['-hwaccel', 'videotoolbox', '-i', out, '-f', 'null', '-']);
  const decMs = ms(t0);
  // a scrub: one frame shown at each of 15 places (each a fresh decoder, as a jump is; the process start is in it)
  const seeks: number[] = [];
  for (let i = 0; i < 15; i++) {
    const t = ((((i * 7919) % 97) / 97) * (n - 1)) / fps;
    t0 = Date.now();
    ff(['-hwaccel', 'videotoolbox', '-ss', t.toFixed(3), '-i', out, '-frames:v', '1', '-f', 'null', '-']);
    seeks.push(ms(t0));
  }
  const bytes = fs.statSync(out).size;
  const row = {
    name: v.name,
    kbPerFrame: +(bytes / n / 1024).toFixed(1),
    mbitPerS: +((bytes * 8) / (n / fps) / 1e6).toFixed(1),
    psnrMean: +(ps.reduce((a, b) => a + b, 0) / ps.length).toFixed(1),
    psnrMin: +Math.min(...ps).toFixed(1),
    encodeFps: +(n / (encMs / 1000)).toFixed(0),
    decodeFps: +(n / (decMs / 1000)).toFixed(0),
    seekMs: { p50: seeks.sort((a, b) => a - b)[7], p95: seeks[14] },
  };
  rows.push(row);
  console.log(JSON.stringify(row));
}
result.segments = rows;
fs.mkdirSync(path.join(REPO, 'out'), { recursive: true });
const file = path.join(REPO, 'out', `bake-mac-${Date.now()}.json`);
fs.writeFileSync(file, JSON.stringify(result, null, 2));
console.log(`written to ${path.relative(REPO, file)}`);
fs.rmSync(tmp, { recursive: true, force: true });
