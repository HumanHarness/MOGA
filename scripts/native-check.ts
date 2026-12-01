// Looks at the pictures studio/test/native.test.tsx took of the real desktop app and fails on what a person would see
// is broken: a blank picture, or a preview that draws nothing (one flat colour where the composition should be).
//   node scripts/native-check.ts [dir] [--update]   (default out/studio-native; --update accepts the drag numbers)
// It also holds the frame rate and frame costs logged while the test drags the playhead (--fps, between the
// "perf drag begin/end" lines of run.log) against this machine's baseline (scripts/baseline.ts).
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { accept, baselineOf, compare, machine, print, type Metrics } from './baseline.ts';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = process.argv.slice(2);
const dir = path.resolve(args.find((a) => !a.startsWith('--')) || path.join(REPO, 'out/studio-native'));
if (!fs.existsSync(dir)) {
  console.error(`no pictures in ${dir}: run the native tests first (pnpm studio:native)`);
  process.exit(2);
}

/** How many distinct colours (quantised) a region has: a blank region has one or two. */
function variety(png: PNG, x0: number, y0: number, w: number, h: number) {
  const seen = new Set<number>();
  for (let y = y0; y < y0 + h; y += 3)
    for (let x = x0; x < x0 + w; x += 3) {
      const i = (png.width * y + x) << 2;
      seen.add(((png.data[i] >> 4) << 8) | ((png.data[i + 1] >> 4) << 4) | (png.data[i + 2] >> 4));
    }
  return seen.size;
}

// where the stage sits in each picture, in window points: the test logs it (stage-box <file> x y w h) into run.log
const boxes = new Map<string, number[]>();
const log = path.join(dir, 'run.log');
if (fs.existsSync(log))
  for (const m of fs.readFileSync(log, 'utf8').matchAll(/stage-box (\S+) ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)/g)) boxes.set(m[1], m.slice(2).map(Number));

let failed = 0;
const report = (ok: boolean, what: string) => {
  console.log(`${ok ? '✓' : '✗'} ${what}`);
  if (!ok) failed++;
};
for (const f of fs
  .readdirSync(dir)
  .filter((x) => x.endsWith('.png'))
  .sort()) {
  const png = PNG.sync.read(fs.readFileSync(path.join(dir, f)));
  const all = variety(png, 0, 0, png.width, png.height);
  report(all > 8, `${f}: the window draws (${all} colours)`);
  if (f.startsWith('stage-')) {
    // the upper left middle of the stage alone: below it the selection card sits, and in its top right corner the --fps
    // readout (measured on macOS: x 1170-1332 of 1440), either of which would add colours to a blank stage
    const b = boxes.get(f);
    if (!b) {
      report(false, `${f}: run.log does not say where the stage is (run pnpm studio:native, which writes it)`);
      continue;
    }
    const s = png.width / 1440;
    const [x, y, w, h] = b.map((n) => n * s);
    const v = variety(png, Math.round(x + w * 0.1), Math.round(y + h * 0.1), Math.round(w * 0.55), Math.round(h * 0.4));
    report(v > 4, `${f}: the preview shows the composition (${v} colours in the stage's upper middle)`);
  }
}
// the tests' own verdict, which the pipe into run.log would otherwise hide
if (fs.existsSync(log)) {
  const m = [...fs.readFileSync(log, 'utf8').matchAll(/(\d+) passed, (\d+) failed/g)].at(-1);
  report(!!m && m[2] === '0', m ? `the native tests: ${m[1]} passed, ${m[2]} failed` : 'the native tests did not finish (see run.log)');
}
// the drag: NSH's --fps lines, e.g. "fps 58/60 frame 6.73/0.17/36.91/36.91 gap … cpu 31% mem 62.6 MB"
if (fs.existsSync(log)) {
  const text = fs.readFileSync(log, 'utf8');
  const a = text.indexOf('perf drag begin'),
    b = text.indexOf('perf drag end');
  // the first readout after "begin" still holds the second before the drag: it is left out
  const lines =
    a >= 0 && b > a
      ? text
          .slice(a, b)
          .split('\n')
          .filter((l) => /fps \d+\//.test(l))
          .slice(1)
      : [];
  const fps: number[] = [],
    frame: number[] = [],
    p95: number[] = [],
    worst: number[] = [],
    cpu: number[] = [],
    mem: number[] = [];
  for (const l of lines) {
    // frame mean/p50/p95/max over the last second
    const m = /fps (\d+)\/\d+ frame ([\d.]+)\/[\d.]+\/([\d.]+)\/([\d.]+)/.exec(l);
    if (!m) continue;
    fps.push(+m[1]);
    frame.push(+m[2]);
    p95.push(+m[3]);
    worst.push(+m[4]);
    const c = /cpu (\d+)%/.exec(l),
      r = /mem ([\d.]+) MB/.exec(l);
    if (c) cpu.push(+c[1]);
    if (r) mem.push(+r[1]);
  }
  if (fps.length) {
    const med = (x: number[]) => [...x].sort((p, q) => p - q)[Math.floor(x.length / 2)];
    const results: Metrics = {
      'drag.fps': med(fps),
      'drag.frame.meanms': +med(frame).toFixed(1),
      'drag.frame.p95ms': +med(p95).toFixed(1),
      'drag.frame.maxms': +Math.max(...worst).toFixed(1),
      ...(cpu.length ? { 'drag.cpu%': Math.max(...cpu) } : {}),
      ...(mem.length ? { 'drag.memMB': Math.round(Math.max(...mem)) } : {}),
    };
    const key = `native-${machine()}`;
    const prior = baselineOf(key);
    const rows = compare(results, prior?.metrics);
    print(rows);
    failed += rows.filter((r) => r.bad).length;
    fs.writeFileSync(path.join(dir, 'perf.json'), JSON.stringify({ key, results, baseline: prior ?? null, rows }, null, 2) + '\n');
    if (args.includes('--update') || !prior) {
      accept(key, results);
      console.log(`accepted as the drag baseline for ${key} (bench/baseline.json): commit it with the change`);
    }
  } else if (a >= 0) console.log('· no frame-rate lines during the drag (a web run has none: run on a desktop host with --fps)');
}
if (failed) process.exitCode = 1;
