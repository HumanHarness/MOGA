// Performance baseline: the same compositions measured the same way after every change, compared with the last
// accepted numbers for this machine (bench/baseline.json), so a change that makes MOGA slower, heavier or less exact
// shows up as a failure instead of a feeling.
//   node scripts/bench.ts            measure, compare, write out/bench/report.json; exit 1 on a regression
//   node scripts/bench.ts --update   measure and accept these numbers as this machine's baseline
// What it measures, on a fresh copy of examples/tobs (nothing cached):
//   render    each composition to MP4, cold and again warm (the frame cache): seconds, frames per second, peak memory
//             and mean CPU of everything rendering (node, Chromium, ffmpeg)
//   accuracy  the video has exactly the frames it should, and at each key frame CI checks and in the middle of every
//             cut the video shows that frame, not the one before or after, and looks like its still (goldens are CI's)
//   scrub     the stage page painting a drag across the film, as the preview does while the playhead is dragged:
//             milliseconds per painted frame (median, p95, worst), JS heap, and main-thread busy time
// What counts as worse (and the slack noisy machines get) is in scripts/baseline.ts; accuracy has no slack.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { chromium } from 'playwright';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';
import { accept, baselineOf, commit, compare, machine, print, type Metrics } from './baseline.ts';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const COMPOSITIONS = ['teaser', 'teaser-slash'];
const update = process.argv.includes('--update');
const outDir = path.join(REPO, 'out/bench');
fs.mkdirSync(outDir, { recursive: true });

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-'));
fs.cpSync(path.join(REPO, 'examples/tobs'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const ctx = createContext(dir);
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

/** Memory and CPU of this process and everything it started, sampled while `work` runs. */
async function sampled<T>(work: () => Promise<T>): Promise<{ value: T; seconds: number; peakMB: number; cpu: number }> {
  const tree = () => {
    const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,rss=,pcpu='])
      .toString()
      .trim()
      .split('\n')
      .map((l) => l.trim().split(/\s+/).map(Number));
    const mine = new Set([process.pid]);
    for (let grew = true; grew;) {
      grew = false;
      for (const [pid, ppid] of rows)
        if (mine.has(ppid) && !mine.has(pid)) {
          mine.add(pid);
          grew = true;
        }
    }
    const own = rows.filter(([pid]) => mine.has(pid));
    return { rss: own.reduce((s, r) => s + r[2], 0) / 1024, cpu: own.reduce((s, r) => s + r[3], 0) };
  };
  let peak = 0;
  const cpus: number[] = [];
  const timer = setInterval(() => {
    const s = tree();
    peak = Math.max(peak, s.rss);
    cpus.push(s.cpu);
  }, 250);
  const t0 = performance.now();
  try {
    const value = await work();
    return {
      value,
      seconds: +((performance.now() - t0) / 1000).toFixed(2),
      peakMB: Math.round(peak),
      cpu: Math.round(cpus.reduce((a, b) => a + b, 0) / Math.max(1, cpus.length)),
    };
  } finally {
    clearInterval(timer);
  }
}

const probeFrames = (f: string) =>
  +execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', f])
    .toString()
    .trim();
/** Frames n-1, n and n+1 of a video as PNGs. */
function framesAround(video: string, n: number): PNG[] {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-f-'));
  const pick = [n - 1, n, n + 1].filter((k) => k >= 0);
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-i',
    video,
    '-vf',
    `select='${pick.map((k) => `eq(n\\,${k})`).join('+')}'`,
    '-fps_mode',
    'passthrough',
    path.join(d, 'f%d.png'),
  ]);
  return fs
    .readdirSync(d)
    .sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1)))
    .map((f) => PNG.sync.read(fs.readFileSync(path.join(d, f))));
}
const differs = (a: PNG, b: PNG) =>
  a.width !== b.width || a.height !== b.height ? 1 : pixelmatch(a.data, b.data, null, a.width, a.height, { threshold: 0.1 }) / (a.width * a.height);

const results: Metrics = {};
const accuracy: string[] = [];

// ---- render and accuracy
for (const name of COMPOSITIONS) {
  const cold = await sampled(() => run('render', { composition: name, theme: 'light', out: `out/${name}.mp4` }));
  const warm = await sampled(() => run('render', { composition: name, theme: 'light', out: `out/${name}-warm.mp4` }));
  const frames = cold.value.frames as number;
  results[`render.${name}.cold.seconds`] = cold.seconds;
  results[`render.${name}.cold.fps`] = +(frames / cold.seconds).toFixed(1);
  results[`render.${name}.cold.peakMB`] = cold.peakMB;
  results[`render.${name}.cold.cpu%`] = cold.cpu;
  results[`render.${name}.warm.seconds`] = warm.seconds;

  const video = path.join(dir, `out/${name}.mp4`);
  const got = probeFrames(video);
  if (got !== frames) accuracy.push(`${name}: the video has ${got} frames, the composition ${frames}`);
  // the key frames CI checks, plus frames in the middle of every cut (where a frame off shows most), each painted as
  // a still with its neighbours (the path goldens and checks use) and compared with the same frame of the video
  const c = ctx.project.compiled({ composition: name });
  const cuts = c.scenes.slice(1).map((sc) => Math.round(sc.start * c.meta.fps) + 2);
  const keys = [...new Set([...fs.readdirSync(path.join(dir, 'golden', name)).map((f) => parseInt(f.slice(1))), ...cuts])]
    .filter((n) => n > 0 && n < frames - 1)
    .sort((a, b) => a - b);
  const around = [...new Set(keys.flatMap((n) => [n - 1, n, n + 1]))];
  const stills = await ctx.renderer.stills({ composition: name }, around, { theme: 'light', outDir: path.join(dir, 'bench-stills', name) });
  const still = new Map(stills.map((x) => [x.frame, PNG.sync.read(fs.readFileSync(x.file))]));
  let worst = 0;
  for (const n of keys) {
    const v = framesAround(video, n)[1];
    const here = differs(still.get(n)!, v);
    worst = Math.max(worst, here);
    // the video frame looks clearly more like the moment before or after than its own (frames of a hold or a slow drift
    // are all alike, and H.264 noise picks among them: a few hundredths of a percent either way is not an error)
    for (const k of [n - 1, n + 1]) {
      const there = differs(still.get(k)!, v);
      if (there < here / 2 && here - there > 0.0005)
        accuracy.push(`${name}: video frame ${n} shows frame ${k} (${(there * 100).toFixed(2)}% off it, ${(here * 100).toFixed(2)}% off its own)`);
    }
    // H.264 smooths edges; more than 1% of the picture changed is a different picture
    if (here > 0.01) accuracy.push(`${name}: video frame ${n} differs from its still in ${(here * 100).toFixed(1)}% of the picture`);
  }
  results[`accuracy.${name}.worstDiff%`] = +(worst * 100).toFixed(2);
}

// ---- scrub: the stage page paints a drag across the film
const server = await listen(createStageHandler(ctx.project), 0);
const port = (server.address() as { port: number }).port;
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  await page.goto(`http://127.0.0.1:${port}/runtime/stage.html`);
  for (const name of COMPOSITIONS) {
    await page.evaluate((c) => {
      (window as any).TOTAL = undefined;
      postMessage(JSON.stringify({ type: 'load', composition: c }), '*');
    }, name);
    await page.waitForFunction(() => typeof (window as any).TOTAL === 'number', null, { timeout: 30000 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const before = await cdp.send('Performance.getMetrics');
    // 240 positions there and back, one per painted frame, as a two-second drag at 120 Hz
    const ms: number[] = await page.evaluate(async () => {
      const w = window as any;
      const out: number[] = [];
      const steps = 240;
      for (let i = 0; i < steps; i++) {
        const k = i < steps / 2 ? i / (steps / 2) : 2 - i / (steps / 2);
        const t0 = performance.now();
        w.renderFrame(k * w.TOTAL);
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        out.push(performance.now() - t0);
      }
      return out;
    });
    const after = await cdp.send('Performance.getMetrics');
    const m = (r: typeof after, k: string) => r.metrics.find((x) => x.name === k)?.value ?? 0;
    ms.sort((a, b) => a - b);
    const q = (p: number) => +ms[Math.min(ms.length - 1, Math.floor(p * ms.length))].toFixed(1);
    results[`scrub.${name}.p50ms`] = q(0.5);
    results[`scrub.${name}.p95ms`] = q(0.95);
    results[`scrub.${name}.maxms`] = +ms[ms.length - 1].toFixed(1);
    results[`scrub.${name}.heapMB`] = +(m(after, 'JSHeapUsedSize') / 1048576).toFixed(1);
    results[`scrub.${name}.busy%`] = Math.round(
      ((m(after, 'TaskDuration') - m(before, 'TaskDuration')) / (m(after, 'Timestamp') - m(before, 'Timestamp') || 1)) * 100,
    );
  }
} finally {
  await browser.close();
  server.close();
  await ctx.renderer.close();
}

// ---- compare with this machine's baseline
const key = machine();
const prior = baselineOf(key);
const rows = compare(results, prior?.metrics);
const regressions = [...accuracy, ...rows.filter((r) => r.bad).map((r) => `${r.metric}: ${r.now} (baseline ${r.baseline}, ${r.change})`)];
const report = {
  machine: key,
  at: new Date().toISOString(),
  commit: commit(),
  baseline: prior ? { at: prior.at, commit: prior.commit } : null,
  rows,
  regressions,
};
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2) + '\n');

console.log(
  `MOGA bench on ${key} at ${report.commit}${prior ? `, against the baseline from ${prior.commit || prior.at}` : ', no baseline for this machine yet'}`,
);
print(rows);
for (const a of accuracy) console.log(`✗ ${a}`);
if (update || !prior) {
  if (accuracy.length) {
    console.log('not accepted as the baseline: frames are wrong (fix them first)');
    process.exitCode = 1;
  } else {
    accept(key, results);
    console.log(`accepted as the baseline for ${key} (bench/baseline.json): commit it with the change`);
  }
} else if (regressions.length) {
  console.log(`${regressions.length} regression(s). If they are expected, say why in the commit and run with --update.`);
  process.exitCode = 1;
}
fs.rmSync(dir, { recursive: true, force: true });
