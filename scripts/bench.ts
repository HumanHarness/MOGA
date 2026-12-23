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
//   edit      the stage page loading the composition it shows again, as the preview does after every edit (examples/tobs
//             and examples/product-ui, whose 3D devices are the costly kind): milliseconds to its answer (median, p95),
//             main-thread task time per load, and the JS heap after 20 loads
//   playback  N footage tracks (1080p30 and 4K60, a different clip on each) playing in the stage in real time, as the
//             Studio plays them: pictures each track shows per second (mean and worst track), how many frames behind
//             the clock a shown picture is (p95), and the CPU cores the browser and the stage server keep busy
// On Windows a probe beside the measurements finds the moments when the whole machine stopped (bench-stalls.ts). Their
// time is taken out of the numbers and said. A measurement that was stopped for too much of its time is refused, and so
// is one beside which other programs kept too many cores busy: they slow playback and the start of every process.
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
import { observePlayback, playbackMetrics } from './bench-playback.ts';
import { busySeconds, MOST_ELSEWHERE, now, overlaps, stallProbe, withoutStalls, type Span } from './bench-stalls.ts';

process.env.MOGA_FILE_MANAGER = 'off';
const windows = process.platform === 'win32' ? await import('./bench-windows.ts') : undefined;
const probe = windows && (await stallProbe());

const REPO = path.resolve(import.meta.dirname, '..');
const COMPOSITIONS = ['teaser', 'teaser-slash'];
const update = process.argv.includes('--update');
const outDir = path.join(REPO, 'out/bench');
fs.mkdirSync(outDir, { recursive: true });

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-'));
fs.cpSync(path.join(REPO, 'examples/tobs'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const ctx = createContext(dir);
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

/** The measurements that say too little about MOGA, and what was taken out of the rest. */
const refused: string[] = [];
const removed: { measurement: string; stalledSeconds: number; ofSeconds: number; stalls: number }[] = [];
/** The cores other programs kept busy during each measurement. */
const elsewhere: Record<string, number> = {};
/** Starts a measurement on a machine that others use too: on Windows its end says when the whole machine stopped, its
 * seconds without that, and whether to refuse it, for the stops or for what other programs used. `usage` is MOGA's own
 * use so far. */
function measuring(key: string) {
  const from = now();
  const usage = windows?.windowsUsage(probe?.pid);
  const busy = busySeconds();
  // often enough to count children that start and end meanwhile
  const timer = usage && setInterval(usage, 250);
  return {
    usage,
    stop: () => clearInterval(timer),
    async end() {
      clearInterval(timer);
      const span = { from, to: now() };
      const of = (span.to - span.from) / 1000;
      const own = usage?.();
      const others = own ? Math.max(0, busySeconds() - busy - own.seconds) / of : 0;
      const stalls = ((await probe?.stalls()) ?? []).filter((s) => overlaps(s, span));
      const left = withoutStalls(span, stalls);
      if (stalls.length) removed.push({ measurement: key, stalledSeconds: +left.stalled.toFixed(2), ofSeconds: +of.toFixed(2), stalls: stalls.length });
      if (own) elsewhere[key] = +others.toFixed(2);
      const crowded = others > os.cpus().length * MOST_ELSEWHERE;
      if (left.refused) refused.push(`${key}: the machine was stopped for ${left.stalled.toFixed(1)} of ${of.toFixed(1)} s`);
      else if (crowded) refused.push(`${key}: other programs kept ${others.toFixed(1)} of ${os.cpus().length} cores busy`);
      return { ...left, stalls, own, refused: left.refused || crowded };
    },
  };
}
/** The milliseconds of each step, without the steps the machine stopped in. */
const steady = (steps: { at: number; ms: number }[], stalls: Span[]) =>
  steps
    .filter(({ at, ms }) => !stalls.some((s) => overlaps(s, { from: at, to: at + ms })))
    .map((s) => s.ms)
    .sort((a, b) => a - b);

/** Memory and CPU of this process and everything it started, sampled while `work` runs. */
async function sampled<T>(key: string, work: () => Promise<T>): Promise<{ value: T; seconds: number; peakMB: number; cpu: number; refused: boolean }> {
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
  const measured = measuring(key);
  const { usage } = measured;
  let peak = 0;
  const cpus: number[] = [];
  const timer = setInterval(() => {
    if (usage) {
      peak = Math.max(peak, usage().rss);
      return;
    }
    const s = tree();
    peak = Math.max(peak, s.rss);
    cpus.push(s.cpu);
  }, 250);
  try {
    const value = await work();
    const { seconds, refused, own: end } = await measured.end();
    return {
      value,
      refused,
      seconds: +seconds.toFixed(2),
      peakMB: Math.round(Math.max(peak, end?.rss ?? 0)),
      cpu: Math.round(end ? (end.seconds / seconds) * 100 : cpus.reduce((a, b) => a + b, 0) / Math.max(1, cpus.length)),
    };
  } finally {
    clearInterval(timer);
    measured.stop();
  }
}

// parseInt: ffprobe 9 ends a csv row with a comma ("320,")
const probeFrames = (f: string) =>
  parseInt(
    execFileSync('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-count_frames',
      '-show_entries',
      'stream=nb_read_frames',
      '-of',
      'csv=p=0',
      f,
    ]).toString(),
    10,
  );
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
const only = process.argv
  .find((a) => a.startsWith('--only='))
  ?.slice(7)
  .split(',');
const measures = (m: string) => !only || only.includes(m);
const accuracy: string[] = [];

// ---- render and accuracy
for (const name of measures('render') ? COMPOSITIONS : []) {
  const cold = await sampled(`render.${name}.cold`, () => run('render', { composition: name, theme: 'light', out: `out/${name}.mp4` }));
  const warm = await sampled(`render.${name}.warm`, () => run('render', { composition: name, theme: 'light', out: `out/${name}-warm.mp4` }));
  const frames = cold.value.frames as number;
  if (!cold.refused) {
    results[`render.${name}.cold.seconds`] = cold.seconds;
    results[`render.${name}.cold.fps`] = +(frames / cold.seconds).toFixed(1);
    results[`render.${name}.cold.peakMB`] = cold.peakMB;
    results[`render.${name}.cold.cpu%`] = cold.cpu;
  }
  if (!warm.refused) results[`render.${name}.warm.seconds`] = warm.seconds;

  const video = path.join(dir, `out/${name}.mp4`);
  const got = probeFrames(video);
  if (got !== frames) accuracy.push(`${name}: the video has ${got} frames, the composition ${frames}`);
  // the key frames CI checks, plus frames in the middle of every cut (where a frame off shows most), each painted as
  // a still with its neighbours (the path goldens and checks use) and compared with the same frame of the video
  const c = ctx.project.compiled({ composition: name });
  const cuts = c.groups
    .filter((g) => g.parent === '')
    .slice(1)
    .map((sc) => Math.round(sc.start * c.meta.fps) + 2);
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
// The Windows and Mac headless shells can lack the hardware H.264 decoder the stage asks for.
// Use full Chromium headlessly on both, so playback can use WebCodecs instead of requesting a still per frame.
const full = process.platform === 'darwin' || process.platform === 'win32';
const browser = await chromium.launch(full ? { channel: 'chromium' } : {});
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  await page.goto(`http://127.0.0.1:${port}/runtime/stage.html`);
  for (const name of measures('scrub') ? COMPOSITIONS : []) {
    await page.evaluate((c) => {
      (window as any).TOTAL = undefined;
      postMessage(JSON.stringify({ type: 'load', composition: c }), '*');
    }, name);
    await page.waitForFunction(() => typeof (window as any).TOTAL === 'number', null, { timeout: 30000 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const before = await cdp.send('Performance.getMetrics');
    // 240 positions there and back, one per painted frame, as a two-second drag at 120 Hz
    const measured = measuring(`scrub.${name}`);
    const steps = await page.evaluate(async () => {
      const w = window as any;
      const out: { at: number; ms: number }[] = [];
      const steps = 240;
      for (let i = 0; i < steps; i++) {
        const k = i < steps / 2 ? i / (steps / 2) : 2 - i / (steps / 2);
        const t0 = performance.now();
        w.renderFrame(k * w.TOTAL);
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        out.push({ at: performance.timeOrigin + t0, ms: performance.now() - t0 });
      }
      return out;
    });
    const { stalls, refused: no } = await measured.end();
    if (no) continue;
    const ms = steady(steps, stalls);
    const after = await cdp.send('Performance.getMetrics');
    const m = (r: typeof after, k: string) => r.metrics.find((x) => x.name === k)?.value ?? 0;
    const q = (p: number) => +ms[Math.min(ms.length - 1, Math.floor(p * ms.length))].toFixed(1);
    results[`scrub.${name}.p50ms`] = q(0.5);
    results[`scrub.${name}.p95ms`] = q(0.95);
    results[`scrub.${name}.maxms`] = +ms[ms.length - 1].toFixed(1);
    results[`scrub.${name}.heapMB`] = +(m(after, 'JSHeapUsedSize') / 1048576).toFixed(1);
    // the browser counts a stall as work when it falls in a task: which part was, it cannot say
    if (!stalls.length)
      results[`scrub.${name}.busy%`] = Math.round(
        ((m(after, 'TaskDuration') - m(before, 'TaskDuration')) / (m(after, 'Timestamp') - m(before, 'Timestamp') || 1)) * 100,
      );
  }
  if (measures('edit')) await edits(browser);
  if (measures('playback')) await playback(browser, port);
} finally {
  await browser.close();
  server.close();
  await ctx.renderer.close();
  await probe?.close();
  fs.rmSync(dir, { recursive: true, force: true });
}

// ---- edit: the stage loading the composition it shows again, as the preview does after every edit
async function edits(browser: import('playwright').Browser) {
  const EDITS = [
    { example: 'tobs', composition: 'teaser' },
    { example: 'product-ui', composition: 'showcase' },
  ];
  const LOADS = 20;
  for (const { example, composition } of EDITS) {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-edit-'));
    fs.cpSync(path.join(REPO, 'examples', example), copy, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
    const srv = await listen(createStageHandler(createContext(copy).project), 0);
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    try {
      // the host's side of the stage: its answers, with when they came
      await page.addInitScript(() => {
        const w = window as any;
        w.answers = [];
        w.nsh = { postMessage: (s: string) => w.answers.push([performance.now(), JSON.parse(s)]) };
      });
      await page.goto(`http://127.0.0.1:${(srv.address() as { port: number }).port}/runtime/stage.html`);
      await page.waitForFunction(() => (window as any).answers.some((a: any) => a[1].type === 'hello'));
      const load = (seq: number) =>
        page.evaluate(
          async ([composition, seq]) => {
            const w = window as any;
            const t0 = performance.now();
            postMessage(JSON.stringify({ type: 'load', composition, seq }), '*');
            for (;;) {
              const a = w.answers.find((a: any) => a[1].seq === seq && (a[1].type === 'loaded' || a[1].type === 'error'));
              if (a) return { at: performance.timeOrigin + t0, ms: a[1].type === 'loaded' ? a[0] - t0 : -1 };
              await new Promise((r) => setTimeout(r, 2));
            }
          },
          [composition, seq] as const,
        );
      // the first load builds everything; the edits after it are what is measured
      if ((await load(0)).ms < 0) throw new Error(`edit: ${example}/${composition} did not load`);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Performance.enable');
      const before = await cdp.send('Performance.getMetrics');
      const measured = measuring(`edit.${example}`);
      const loads: { at: number; ms: number }[] = [];
      for (let k = 1; k <= LOADS; k++) loads.push(await load(k));
      const { stalls, refused: no } = await measured.end();
      if (no) continue;
      const ms = steady(loads, stalls);
      await cdp.send('HeapProfiler.collectGarbage');
      const after = await cdp.send('Performance.getMetrics');
      const m = (r: typeof after, k: string) => r.metrics.find((x) => x.name === k)?.value ?? 0;
      const q = (p: number) => +ms[Math.min(ms.length - 1, Math.floor(p * ms.length))].toFixed(1);
      results[`edit.${example}.p50ms`] = q(0.5);
      results[`edit.${example}.p95ms`] = q(0.95);
      if (!stalls.length) results[`edit.${example}.taskms`] = +(((m(after, 'TaskDuration') - m(before, 'TaskDuration')) * 1000) / LOADS).toFixed(1);
      results[`edit.${example}.heapMB`] = +(m(after, 'JSHeapUsedSize') / 1048576).toFixed(1);
    } finally {
      await page.close();
      srv.close();
      fs.rmSync(copy, { recursive: true, force: true });
    }
  }
}

// ---- playback: footage tracks playing in real time
async function playback(browser: import('playwright').Browser, port: number) {
  const FORMATS = [
    { name: '1080p30', w: 1920, h: 1080, fps: 30, tracks: [1, 4, 9] },
    { name: '2160p60', w: 3840, h: 2160, fps: 60, tracks: [1, 2, 4] },
  ];
  const SECONDS = 6;
  for (const f of FORMATS) {
    // a different clip on every track (so no two tracks share a decode), made once and kept in out/bench/footage:
    // a moving test pattern with grain, H.264 High, one keyframe a second, like camera footage
    const clips = path.join(outDir, 'footage', f.name);
    fs.mkdirSync(clips, { recursive: true });
    for (let k = 0; k < Math.max(...f.tracks); k++) {
      const out = path.join(clips, `clip${k}.mp4`);
      if (fs.existsSync(out)) continue;
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        `testsrc2=size=${f.w}x${f.h}:rate=${f.fps}:duration=${SECONDS + 4}`,
        '-vf',
        `hue=h=${k * 37},noise=alls=10:allf=t`,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '20',
        '-g',
        String(f.fps),
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        out + '.tmp.mp4',
      ]);
      fs.renameSync(out + '.tmp.mp4', out);
    }
    const media = path.join(dir, 'media', f.name);
    fs.mkdirSync(path.dirname(media), { recursive: true });
    if (!fs.existsSync(media)) fs.symlinkSync(clips, media, process.platform === 'win32' ? 'junction' : 'dir');
    for (const n of f.tracks) {
      const cols = Math.ceil(Math.sqrt(n)),
        rows = Math.ceil(n / cols);
      const cw = 1920 / cols,
        ch = 1080 / rows;
      const name = `footage-${f.name}-${n}`;
      const key = `playback.${f.name}.${n}`;
      const layers = Array.from({ length: n }, (_, k) => ({
        id: `t${k}`,
        type: 'video',
        props: { src: `/media/${f.name}/clip${k}.mp4`, x: (k % cols) * cw + cw / 2, y: Math.floor(k / cols) * ch + ch / 2, w: cw, h: ch, fit: 'cover' },
      }));
      fs.writeFileSync(
        path.join(dir, 'compositions', name + '.json'),
        JSON.stringify({
          version: 1,
          meta: { width: 1920, height: 1080, fps: f.fps, theme: 'dark' },
          scenes: [{ id: 'grid', start: 0, end: SECONDS + 2, layers }],
        }),
      );
      const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
      await page.goto(`http://127.0.0.1:${port}/runtime/stage.html`);
      await page.evaluate((c) => postMessage(JSON.stringify({ type: 'load', composition: c }), '*'), name);
      await page.waitForFunction(() => typeof (window as any).TOTAL === 'number', null, { timeout: 300000 });
      // the stills for the first frame of each clip are made on first use: done before the clock starts, as on opening
      await page.evaluate(() => (window as any).renderFrame(0));
      const measured = measuring(key);
      const before = windows ? 0 : cpuOf(process.pid);
      const playbackRun = page.evaluate(observePlayback, { secs: SECONDS, fps: f.fps });
      const r = await playbackRun.finally(measured.stop);
      // The Windows snapshots also span the decoder warmup before the playback clock starts.
      const { seconds, stalls, own, refused: no } = await measured.end();
      const cores = own ? own.seconds / seconds : (cpuOf(process.pid) - before) / r.wall;
      await page.close();
      console.log(key, 'frames shown per track', r.shown);
      if (no) continue;
      // Keep the other scenarios and the render evidence in the report. An accuracy
      // failure vetoes acceptance even on a new machine or with --update.
      let metrics;
      try {
        metrics = playbackMetrics(key, n, f.fps, r, stalls);
      } catch (error) {
        accuracy.push(String(error));
        continue;
      }
      results[`${key}.mean.fps`] = metrics.mean;
      results[`${key}.worst.fps`] = metrics.worst;
      results[`${key}.lagFrames`] = metrics.lagFrames;
      results[`${key}.cores`] = +cores.toFixed(2);
    }
  }
}

/** CPU seconds used so far by a process and everything it started (Linux: /proc; macOS: ps). */
function cpuOf(root: number): number {
  const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,time='])
    .toString()
    .trim()
    .split('\n')
    .map((l) => l.trim().split(/\s+/));
  const mine = new Set([root]);
  for (let grew = true; grew;) {
    grew = false;
    for (const [pid, ppid] of rows)
      if (mine.has(+ppid) && !mine.has(+pid)) {
        mine.add(+pid);
        grew = true;
      }
  }
  let sum = 0;
  for (const [pid, , time] of rows) {
    if (!mine.has(+pid)) continue;
    try {
      const st = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
      sum += (+st[11] + +st[12]) / 100;
    } catch {
      const p = time.split(/[-:]/).map(Number);
      sum += p.reduceRight((a, v, i, all) => a + v * [1, 60, 3600, 86400][all.length - 1 - i], 0);
    }
  }
  return sum;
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
  beside: { removed, elsewhere, refused },
};
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2) + '\n');

console.log(
  `MOGA bench on ${key} at ${report.commit}${prior ? `, against the baseline from ${prior.commit || prior.at}` : ', no baseline for this machine yet'}`,
);
print(rows);
for (const a of accuracy) console.log(`✗ ${a}`);
for (const r of removed) console.log(`${r.measurement}: ${r.stalledSeconds} of ${r.ofSeconds} s taken out, the machine was stopped (${r.stalls} times)`);
if (refused.length) {
  for (const r of refused) console.log(`✗ ${r}`);
  console.log('refused: this says too little about MOGA (close other programs and measure again)');
  process.exitCode = 1;
} else if (update || !prior) {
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
