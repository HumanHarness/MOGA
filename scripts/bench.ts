// Performance baseline: the same compositions measured the same way after every change, compared with the last
// accepted numbers for this machine (bench/baseline.json), so a change that makes MOGA slower, heavier or less exact
// shows up as a failure instead of a feeling.
//   node scripts/bench.ts            measure, compare, write out/bench/report.json; exit 1 on a regression
//   node scripts/bench.ts --update   measure and accept these numbers as this machine's baseline
// What it measures, on a fresh copy of examples/tobs (nothing cached):
//   render    each composition to MP4, cold and again warm (the frame cache): seconds, frames per second, peak memory
//             and mean CPU of everything rendering (node, moga-gpu, ffmpeg)
//   accuracy  the video has exactly the frames it should, and at each key frame CI checks and in the middle of every
//             cut the video shows that frame, not the one before or after, and looks like its still (goldens are CI's)
// On Windows a probe beside the measurements finds the moments when the whole machine stopped (bench-stalls.ts). Their
// time is taken out of the numbers and said. A measurement that was stopped for too much of its time is refused, and so
// is one beside which other programs kept too many cores busy: they slow the start of every process.
// What counts as worse (and the slack noisy machines get) is in scripts/baseline.ts; accuracy has no slack.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { accept, baselineOf, commit, compare, machine, print, type Metrics } from './baseline.ts';
import { MOST_ELSEWHERE, now, overlaps, stallProbe, withoutStalls } from './bench-stalls.ts';
import { tmpProject } from '../test/helpers.ts';
import { readComposition } from './bench-tsx.ts';

process.env.MOGA_FILE_MANAGER = 'off';
const windows = process.platform === 'win32' ? await import('./bench-windows.ts') : undefined;
const probe = windows && (await stallProbe());

const REPO = path.resolve(import.meta.dirname, '..');
const COMPOSITIONS = ['teaser', 'teaser-slash'];
const update = process.argv.includes('--update');
const outDir = path.join(REPO, 'out/bench');
fs.mkdirSync(outDir, { recursive: true });

const dir = tmpProject();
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
      const others = own ? own.elsewhere / of : 0;
      const stalls = ((await probe?.stalls()) ?? []).filter((s) => overlaps(s, span));
      const left = withoutStalls(span, stalls);
      if (stalls.length) removed.push({ measurement: key, stalledSeconds: +left.stalled.toFixed(2), ofSeconds: +of.toFixed(2), stalls: stalls.length });
      if (own) elsewhere[key] = +others.toFixed(2);
      const crowded = others > os.cpus().length * MOST_ELSEWHERE;
      if (left.refused) refused.push(`${key}: the machine was stopped for ${left.stalled.toFixed(1)} of ${of.toFixed(1)} s`);
      else if (crowded) refused.push(`${key}: other programs kept ${others.toFixed(1)} of ${os.cpus().length} cores busy`);
      return { ...left, own, refused: left.refused || crowded };
    },
  };
}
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
const accuracy: string[] = [];

// ---- render and accuracy
for (const name of COMPOSITIONS) {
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
  const film = await readComposition(dir, name);
  const parts = new Set(film.tree.root[0]!.children.map((e) => e.id));
  const cuts = [...new Set(film.all.filter((e) => parts.has(e.id) && e.start > 0).map((e) => Math.round(e.start * film.fps) + 2))];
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

await ctx.renderer.close();
await probe?.close();
fs.rmSync(dir, { recursive: true, force: true });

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
