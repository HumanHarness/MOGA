// The timeline's clip stills over an hour of footage (docs/decisions/timeline.md#stills, #2164): a track of clips back to
// back, viewed as the Studio's lane views it, from the whole hour down to a frame a few pixels wide, each view asked for
// as the Studio asks (key frames first, nearest the middle first, one batch at a time as core/clip-stills.ts nextAsk
// cuts them). For each view: how long until its first still and until every still it shows, how many stills it made
// and how many it found made (a zoom step finds those of the step before), and the CPU it took (this process and the
// decoders under it, as the machine's busy core-seconds). Then whether the stills hold up drawing: a probe thread wakes
// 60 times a second while LOAD threads keep the cores busy as playback would, first without stills and then while
// successive cold views' stills are made, and counts the wake-ups later than a frame (16.7 ms).
//
//   node scripts/bench-clip-stills.ts [--minutes 60] [--files 12] [--media <folder>] [--load <threads>]
//        [--out <file.json>]
//
// --media reads the video files of a folder in place of making footage. Made footage (a third each 1080p H.264, 4K
// HEVC 10-bit and 720p ProRes Proxy, testsrc2, key frames every 2 s) is kept in out/bench-clip-stills/media for the
// next run; the stills are made afresh in a new folder each run. Writes bench/clip-stills/<machine>.json (or --out)
// and prints a table. Needs ffmpeg and ffprobe.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { nextAsk, slotsOf, type Asked } from '../core/clip-stills.ts';
import { clipStills, clipStrip, stripsDir, type ClipStrip } from '../ops/clip-stills.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (name: string, d: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1]! : d;
};
const minutes = Number(arg('minutes', '60'));
const files = Number(arg('files', '12'));
const load = Number(arg('load', String(Math.max(1, os.availableParallelism() - 2))));
const machine = os.hostname().split('.')[0]!.toLowerCase();
const outFile = path.resolve(arg('out', path.join(REPO, 'bench/clip-stills', `${machine}.json`)));
/** The Studio's lane (px), a still's drawn height (a large track's body) and the height it is made at. */
const LANE = 1600;
const DRAWN = 44;
const MADE = 112;
const FRAME_MS = 1000 / 60;

const VIDEO = /\.(mp4|mov|mkv|mxf|m4v|webm|avi)$/i;
const kinds = [
  { name: 'h264-1080', size: '1920x1080', args: ['-c:v', 'libx264', '-preset', 'veryfast', '-g', '60', '-pix_fmt', 'yuv420p'], ext: 'mp4' },
  {
    name: 'hevc10-2160',
    size: '3840x2160',
    args: ['-c:v', 'libx265', '-preset', 'ultrafast', '-x265-params', 'keyint=60:min-keyint=60:log-level=error', '-pix_fmt', 'yuv420p10le', '-tag:v', 'hvc1'],
    ext: 'mp4',
  },
  { name: 'prores-720', size: '1280x720', args: ['-c:v', 'prores_ks', '-profile:v', '0', '-pix_fmt', 'yuv422p10le'], ext: 'mov' },
];

/** The footage: the given folder's videos, else made once and kept. */
function footage(): string[] {
  const given = arg('media', '');
  if (given) {
    const dir = path.resolve(given);
    return fs
      .readdirSync(dir)
      .filter((f) => VIDEO.test(f))
      .sort()
      .map((f) => path.join(dir, f));
  }
  const dir = path.join(REPO, 'out/bench-clip-stills/media');
  fs.mkdirSync(dir, { recursive: true });
  const each = Math.round((minutes * 60) / files);
  return Array.from({ length: files }, (_, i) => {
    const k = kinds[i % kinds.length]!;
    const f = path.join(dir, `${String(i).padStart(2, '0')}-${k.name}-${each}s.${k.ext}`);
    if (!fs.existsSync(f)) {
      process.stdout.write(`making ${path.basename(f)}…\n`);
      const tmp = `${f}.part.${k.ext}`;
      const r = spawnSync(
        'ffmpeg',
        ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=${k.size}:rate=30,hue=H=${i}*0.5`, '-t', String(each), ...k.args, tmp],
        { stdio: 'inherit' },
      );
      if (r.status) throw new Error(`ffmpeg failed making ${f}`);
      fs.renameSync(tmp, f);
    }
    return f;
  });
}

/** The machine's busy core-seconds so far (every process: the decoders run as children at a lower priority). */
const busy = () => os.cpus().reduce((n, c) => n + (c.times.user + c.times.nice + c.times.sys + c.times.irq) / 1000, 0);
const listed = (dir: string) => new Set(fs.existsSync(dir) ? fs.readdirSync(dir) : []);

type Clip = { src: string; start: number; strip: ClipStrip };
type View = { name: string; perPx: number; scroll: number };
type ViewResult = View & { shown: number; asked: number; made: number; found: number; firstMs: number | null; allMs: number; cpuS: number; missing: number };

/** Every slot a view shows, by file, in the Studio's order: key frames first, then nearest the view's middle. */
function askedIn(clips: Clip[], v: View): Map<string, Asked[]> {
  const by = new Map<string, { a: Asked; d: number }[]>();
  const mid = v.scroll + LANE / 2;
  for (const c of clips) {
    const left = c.start / v.perPx;
    const width = c.strip.ladder.duration / v.perPx;
    if (left > v.scroll + LANE || left + width < v.scroll) continue;
    const slot = Math.max(16, Math.round((DRAWN * c.strip.width) / Math.max(1, c.strip.height)));
    const shown: [number, number] = [v.scroll - left - slot, v.scroll + LANE - left + slot];
    for (const s of slotsOf(c.strip.ladder, { width, from: 0, speed: 1, perPx: v.perPx, slot, shown })) {
      const list = by.get(c.src) ?? [];
      list.push({ a: s.asked, d: Math.abs(left + s.left + s.width / 2 - mid) });
      by.set(c.src, list);
    }
  }
  const out = new Map<string, Asked[]>();
  for (const [src, list] of by) {
    const seen = new Set<number>();
    const sorted = list
      .sort((x, y) => Number(y.a.key) - Number(x.a.key) || x.d - y.d)
      .map((x) => x.a)
      .filter((a) => !seen.has(a.t) && seen.add(a.t));
    out.set(src, sorted);
  }
  return out;
}

/** Asks for a view's stills as the Studio does and times it. */
async function runView(dir: string, outDir: string, clips: Clip[], v: View): Promise<ViewResult> {
  const asked = askedIn(clips, v);
  const before = listed(stripsDir(outDir));
  const cpu0 = busy();
  const t0 = performance.now();
  let first: number | null = null;
  let shown = 0;
  let total = 0;
  for (const list of asked.values()) total += list.length;
  // one batch at a time, as the Studio's queue sends them; a file's key frames before another's grid points
  const queue = [...asked].sort((a, b) => Number(b[1].some((x) => x.key)) - Number(a[1].some((x) => x.key)));
  for (const [src, list] of queue) {
    const ladder = clips.find((c) => c.src === src)!.strip.ladder;
    for (let owed = list; owed.length;) {
      const ask = nextAsk(owed, ladder);
      const got = await clipStills(dir, outDir, src, ask, MADE);
      if (got.length && first === null) first = performance.now() - t0;
      shown += got.length;
      owed = owed.filter((a) => !ask.includes(a));
    }
  }
  const after = listed(stripsDir(outDir));
  const made = [...after].filter((f) => !before.has(f)).length;
  return {
    ...v,
    shown,
    asked: total,
    made,
    found: shown - made,
    firstMs: first === null ? null : Math.round(first),
    allMs: Math.round(performance.now() - t0),
    cpuS: +(busy() - cpu0).toFixed(1),
    missing: total - shown,
  };
}

/** Load threads spinning as playback would, and a probe counting its wake-ups later than a frame, for `ms`. */
async function probe(ms: number, during?: (signal: AbortSignal) => Promise<void>): Promise<{ wakes: number; late: number; worstMs: number }> {
  const spin = `const { parentPort } = require('node:worker_threads'); let stop = false; parentPort.on('message', () => (stop = true));
    (function go() { const end = Date.now() + 50; while (Date.now() < end) Math.sqrt(Math.random()); if (!stop) setImmediate(go); else process.exit(0); })();`;
  const tick = `const { parentPort, workerData } = require('node:worker_threads'); const F = ${FRAME_MS};
    let wakes = 0, late = 0, worst = 0; const start = performance.now(); let next = start + F;
    (function wait() { const now = performance.now(); const behind = now - next; wakes++;
      if (behind > F) late++; if (behind > worst) worst = behind;
      if (now - start > workerData.ms) { parentPort.postMessage({ wakes, late, worstMs: Math.round(worst) }); return; }
      next += F; if (next < now) next = now + F; setTimeout(wait, Math.max(0, next - performance.now())); })();`;
  const spinners = Array.from({ length: load }, () => new Worker(spin, { eval: true }));
  const ticker = new Worker(tick, { eval: true, workerData: { ms } });
  const result = new Promise<{ wakes: number; late: number; worstMs: number }>((res, reject) => {
    ticker.once('message', res);
    ticker.once('error', reject);
  });
  const stop = new AbortController();
  const measured = result.finally(() => {
    stop.abort();
    for (const s of spinners) s.postMessage('stop');
  });
  const [r] = await Promise.all([measured, during?.(stop.signal)]);
  return r;
}

const media = footage();
if (!media.length) throw new Error('no video files');
const tmp = path.parse(os.tmpdir()).root === path.parse(REPO).root ? os.tmpdir() : path.join(REPO, 'out');
const dir = fs.mkdtempSync(path.join(tmp, 'moga-bench-stills-'));
fs.mkdirSync(path.join(dir, 'media'));
const clips: Clip[] = [];
let start = 0;
for (const f of media) {
  const src = `media/${path.basename(f)}`;
  // a link where the system allows one (Windows asks for a privilege for a symbolic one), else a hard link
  try {
    fs.symlinkSync(f, path.join(dir, src));
  } catch {
    fs.linkSync(f, path.join(dir, src));
  }
  const strip = await clipStrip(dir, src);
  clips.push({ src, start, strip });
  start += strip.ladder.duration;
}
const hour = start;
const outDir = path.join(dir, 'out');
process.stdout.write(`${clips.length} files, ${(hour / 60).toFixed(1)} min, lane ${LANE} px, stills ${MADE} px high\n`);

// from the whole timeline in the lane, halving the seconds a pixel down to a frame of 30 fps over about 4 px, each
// view centred on the same point a third of the way in (a person zooming in on one place)
const views: View[] = [];
const at = hour / 3;
for (let perPx = hour / LANE; perPx >= 1 / 120; perPx /= 2)
  views.push({
    name: `${perPx * LANE >= 120 ? `${((perPx * LANE) / 60).toFixed(1)} min` : `${(perPx * LANE).toFixed(1)} s`} in view`,
    perPx,
    scroll: Math.max(0, at / perPx - LANE / 2),
  });
// then a scroll at the last zoom: a lane's width to the right, every still new
const last = views.at(-1)!;
views.push({ name: `${last.name}, scrolled a lane`, perPx: last.perPx, scroll: last.scroll + LANE });

const results: ViewResult[] = [];
for (const v of views) {
  const r = await runView(dir, outDir, clips, v);
  results.push(r);
  process.stdout.write(
    `${r.name.padEnd(28)} stills ${String(r.shown).padStart(4)}  made ${String(r.made).padStart(4)}  found ${String(r.found).padStart(4)}  first ${String(r.firstMs ?? '-').padStart(6)} ms  all ${String(r.allMs).padStart(7)} ms  cpu ${String(r.cpuS).padStart(6)} core-s${r.missing ? `  missing ${r.missing}` : ''}\n`,
  );
}

// drawing with and without stills being made: a view at the middle zoom, far from the others so its stills are new
const mid = views[Math.floor(views.length / 2)]!;
const fresh: View = { name: 'probe', perPx: mid.perPx, scroll: Math.max(0, (hour * 0.8) / mid.perPx - LANE / 2) };
const PROBE_MS = 15000;
const without = await probe(PROBE_MS);
let made = 0;
let started = 0;
const withStills = await probe(PROBE_MS, async (signal) => {
  // Advance one lane at a time. A separate cache per view keeps even a short looping clip cold.
  const range = Math.max(1, hour / mid.perPx - LANE);
  while (!signal.aborted) {
    const scroll = (fresh.scroll + started * LANE) % range;
    const cold = path.join(dir, 'probe', String(started++));
    const asked = askedIn(clips, { ...fresh, scroll });
    if (!asked.size) throw new Error('probe view has no clips');
    for (const [src, list] of asked) {
      const ladder = clips.find((c) => c.src === src)!.strip.ladder;
      for (let owed = list; owed.length;) {
        const ask = nextAsk(owed, ladder);
        const got = await clipStills(dir, cold, src, ask, MADE);
        // Drain the last batch, but count only batches delivered inside the window.
        if (signal.aborted) return;
        made += got.length;
        owed = owed.filter((a) => !ask.includes(a));
      }
    }
  }
});
process.stdout.write(
  `probe at 60 Hz with ${load} busy threads: late ${without.late}/${without.wakes} (worst ${without.worstMs} ms) without stills, ${withStills.late}/${withStills.wakes} (worst ${withStills.worstMs} ms) with ${made} stills delivered across ${started} views\n`,
);

const report = {
  machine,
  at: new Date().toISOString(),
  cpus: os.cpus()[0]?.model,
  cores: os.availableParallelism(),
  platform: process.platform,
  ffmpeg: spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).stdout.split('\n')[0],
  footage: { files: media.map((f) => path.basename(f)), minutes: +(hour / 60).toFixed(1), given: !!arg('media', '') },
  lane: LANE,
  stillHeight: MADE,
  views: results,
  probe: { load, ms: PROBE_MS, without, with: withStills, made, viewsStarted: started },
};
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`wrote ${path.relative(REPO, outFile)}\n`);
fs.rmSync(dir, { recursive: true, force: true });
