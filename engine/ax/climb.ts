// Local hardware experiment. Candidate budgets apply only to their own moga-gpu process.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { PNG } from 'pngjs';
import { materialize } from './cases.ts';
import { validateDraw } from './verify.ts';

const root = path.resolve(import.meta.dirname, '../..');
const baseline = 100;
const trials = 5;
const repeat = 3;
const scenes = ['train', 'holdout'] as const;
type Scene = (typeof scenes)[number];
const sha = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const save = (file: string, data: unknown) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');

type Adapter = { name: string; backend: string; type: string; driver: string };
type Report = Parameters<typeof validateDraw>[0] & { adapter: Adapter; framesPerSecond: number; axLayout: number; axTimedFrames: number };

export function checkSample(report: Report, scene: Scene, layout: number, expected?: Adapter) {
  validateDraw(report, 0, 1);
  const { adapter, size, framesPerSecond: fps } = report;
  if (
    typeof adapter.driver !== 'string' ||
    typeof adapter.name !== 'string' ||
    typeof adapter.backend !== 'string' ||
    !['DiscreteGpu', 'IntegratedGpu'].includes(adapter.type) ||
    /llvmpipe|swiftshader|lavapipe|software|basic render|\bwarp\b/i.test(adapter.name + ' ' + adapter.driver)
  )
    throw new Error('Hardware GPU required');
  if (expected && !isDeepStrictEqual(adapter, expected)) throw new Error('Adapter changed');
  if (report.axTimedFrames !== repeat * report.frames.length) throw new Error('Incomplete timed frames');
  if (report.axLayout !== layout || !(fps > 0) || !Number.isFinite(fps) || !Number.isFinite(1000 / fps))
    throw new Error('Missing layout or invalid throughput');
  const [items, passes] = scene === 'train' ? [62, 61] : [60, 101];
  if (
    size[0] !== 3840 ||
    size[1] !== 2160 ||
    report.frames.some((f) => f.items !== items || f.work.passes + 2 * (f.work.batchedLayers ?? 0) !== passes || !f.work.clearPixels || !f.work.textureBytes)
  )
    throw new Error('Unexpected workload');
  return 1000 / fps;
}

export function summary(times: number[]) {
  if (times.length !== trials || times.some((ms) => !Number.isFinite(ms) || ms <= 0)) throw new Error('Invalid trials');
  const sorted = times.toSorted((a, b) => a - b);
  const min = sorted[0],
    median = sorted[Math.floor(trials / 2)],
    max = sorted.at(-1)!;
  return { min, median, max, noisy: max - min > 0.2 * median };
}

type Work = { clearPixels: number[]; textureBytes: number[] };
type Score = { layout: number; train: ReturnType<typeof summary>; holdout: ReturnType<typeof summary>; work: Work };
export function decide(base: Score, current: Score, candidate: Score, busy: boolean) {
  if (busy) return 'busy';
  if ([base, current, candidate].some((score) => score.train.noisy || score.holdout.noisy)) return 'noisy';
  if (isDeepStrictEqual(candidate.work, current.work) || isDeepStrictEqual(candidate.work, base.work)) return 'same work';
  for (const other of [current, base]) {
    if (candidate.train.max >= other.train.min || candidate.train.median > 0.95 * other.train.median) return 'no clear improvement';
    if (candidate.holdout.median > 1.03 * other.holdout.median) return 'holdout regression';
  }
  return 'advance';
}

// Put the baseline in every round to avoid compounding small regressions against successive incumbents.
export function neighbors(current: number, step: number) {
  const delta = [25, 12, 6][step];
  return [...new Set([baseline, current, current + delta, current - delta])].filter((n) => n >= 50 && n <= 150);
}

type Sample = Work & { step: number; trial: number; layout: number; scene: Scene; ms: number; load: number; loadAfter: number };
export function climb(steps: number, cores: number, measure: (request: Pick<Sample, 'step' | 'trial' | 'layout' | 'scene'>) => Sample) {
  const rounds = [];
  let current = baseline;
  for (let step = 0; step < steps; step++) {
    const policies = neighbors(current, step);
    const samples: Sample[] = [];
    // Rotate which policy runs first so startup and drift do not consistently favour the same layout.
    for (let trial = 0; trial < trials; trial++) {
      const start = trial % policies.length;
      for (const scene of scenes)
        for (const layout of [...policies.slice(start), ...policies.slice(0, start)]) {
          samples.push(measure({ step, trial, scene, layout }));
        }
    }
    const busy = samples.some((s) => Math.max(s.load, s.loadAfter) > cores);
    const scores = policies.map((layout) => {
      const forScene = (scene: Scene) => samples.filter((s) => s.layout === layout && s.scene === scene);
      const train = forScene('train');
      const holdout = forScene('holdout');
      for (const group of [train, holdout]) {
        if (group.some((s) => !isDeepStrictEqual(s.clearPixels, group[0].clearPixels) || !isDeepStrictEqual(s.textureBytes, group[0].textureBytes)))
          throw new Error('Observed work changed across trials');
      }
      const { clearPixels, textureBytes } = train[0];
      return { layout, train: summary(train.map((s) => s.ms)), holdout: summary(holdout.map((s) => s.ms)), work: { clearPixels, textureBytes } };
    });
    const incumbent = scores.find((s) => s.layout === current)!;
    const decisions = scores.filter((s) => s !== incumbent && s.layout !== baseline).map((s) => ({ ...s, reason: decide(scores[0], incumbent, s, busy) }));
    const winner = decisions.filter((d) => d.reason === 'advance').sort((a, b) => a.train.median - b.train.median)[0];
    const recheck = current === baseline ? 'baseline' : decide(scores[0], scores[0], incumbent, busy);
    rounds.push({ baseline: scores[0], incumbent, recheck, decisions });
    if (recheck !== 'baseline' && recheck !== 'advance') {
      current = baseline;
      break;
    }
    if (!winner || decisions.some((d) => d.reason === 'noisy')) break;
    current = winner.layout;
  }
  const inconclusive = rounds.some((round) => round.decisions.some((d) => d.reason === 'busy' || d.reason === 'noisy'));
  return { status: inconclusive ? 'inconclusive' : current === baseline ? 'keep' : 'candidate', layout: inconclusive ? baseline : current, rounds };
}

export function run(args: string[]) {
  const { values: v } = parseArgs({
    args,
    options: { steps: { type: 'string' }, out: { type: 'string' }, replay: { type: 'string' }, help: { type: 'boolean' } },
  });
  if (v.help) {
    console.log('node engine/ax/climb.ts [--steps 1..3 | --replay plan.json] [--out DIR]\nRead docs/ax/gpu-climb.md before using hardware timings.');
    return 0;
  }
  if (v.replay !== undefined && v.steps !== undefined) throw new Error('Choose --steps or --replay');
  const replay = v.replay === undefined ? undefined : JSON.parse(fs.readFileSync(v.replay, 'utf8'));
  const steps = Number(v.steps ?? replay?.steps ?? 2);
  if (!Number.isInteger(steps) || steps < 1 || steps > 3) throw new Error('Expected 1 to 3 steps');
  const sources = {
    train: materialize({ family: 'slots', width: 572, cards: 28 }).b.source,
    holdout: fs.readFileSync(path.join(root, 'engine/fixture/source/cards.tsx'), 'utf8'),
  };
  const plan = { version: 1, steps, baseline, trials, repeat, from: 0, to: 1, train: sha(sources.train), holdout: sha(sources.holdout) };
  if (replay !== undefined && !isDeepStrictEqual(replay, plan)) throw new Error('Plan differs from this checkout');
  const bin = process.env.MOGA_GPU || path.join(root, 'engine/target/release', process.platform === 'win32' ? 'moga-gpu.exe' : 'moga-gpu');
  const binaryHash = sha(fs.readFileSync(bin));
  const base = path.resolve(v.out ?? path.join(root, 'out/gpu-climb'));
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, 'run-'));
  const src = (scene: Scene) => path.join(dir, scene + '.tsx');
  for (const scene of scenes) fs.writeFileSync(src(scene), sources[scene]);
  const replayPath = path.join(dir, 'plan.json');
  save(replayPath, plan);
  const cores = os.cpus().length;
  const samples: Sample[] = [];
  const reference = new Map<Scene, string[]>();
  let adapter: Adapter | undefined;
  const finish = (result: object, code: number) => {
    const report = { dir, replay: replayPath, adapter, binaryHash, cores, completed: samples.length, errors: code ? 1 : 0, ...result };
    save(path.join(dir, 'report.json'), { ...report, samples });
    console.log(JSON.stringify(report));
    return code;
  };
  try {
    const result = climb(steps, cores, (req) => {
      const { scene, layout } = req;
      const out = path.join(dir, String(samples.length));
      const argv = [
        '--source',
        src(scene),
        '--json',
        '--observe',
        '--ax-layout',
        String(layout),
        '--repeat',
        String(repeat),
        '--from',
        '0',
        '--to',
        '1',
        '--out',
        out,
      ];
      const load = os.loadavg()[0];
      save(out + '.args.json', argv);
      const raw = execFileSync(bin, argv, { encoding: 'utf8', timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] });
      const loadAfter = os.loadavg()[0];
      fs.writeFileSync(out + '.json', raw);
      const report: Report = JSON.parse(raw);
      const ms = checkSample(report, scene, layout, adapter);
      adapter ??= report.adapter;
      const hashes = report.frames.map(({ n }) => {
        const bytes = fs.readFileSync(path.join(out, String(n).padStart(5, '0') + '.png'));
        if (!reference.has(scene)) {
          const png = PNG.sync.read(bytes);
          if (png.width !== 3840 || png.height !== 2160) throw new Error('Unexpected PNG size');
        }
        return sha(bytes);
      });
      if (hashes[0] === hashes[1]) throw new Error('Expected motion across frames');
      if (!reference.has(scene)) reference.set(scene, hashes);
      if (!isDeepStrictEqual(reference.get(scene), hashes)) throw new Error('PNG mismatch at sample ' + samples.length);
      const sample = {
        ...req,
        load,
        loadAfter,
        ms,
        hashes,
        clearPixels: report.frames.map((f) => f.work.clearPixels),
        textureBytes: report.frames.map((f) => f.work.textureBytes),
      };
      samples.push(sample);
      return sample;
    });
    if (sha(fs.readFileSync(bin)) !== binaryHash) throw new Error('Executable changed during run');
    return finish(result, 0);
  } catch (error) {
    return finish({ status: 'error', error: error instanceof Error ? error.message : String(error) }, 2);
  }
}
if (import.meta.main) {
  try {
    process.exitCode = run(process.argv.slice(2));
  } catch (error) {
    console.log(JSON.stringify({ status: 'error', error: error instanceof Error ? error.message : String(error) }));
    process.exitCode = 2;
  }
}
