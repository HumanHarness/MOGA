// Repository check for agents working on the renderer. Run node engine/ax/verify.ts --help.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { PNG } from 'pngjs';
import { generateCases, materialize, parseCase, shrinkCase, MAX_CASES, MAX_SEED, type GpuCase } from './cases.ts';

const root = path.resolve(import.meta.dirname, '../..');
const usage = `node engine/ax/verify.ts [--seed N] [--count N | --index N] [--budget N] [--out DIR]
node engine/ax/verify.ts --replay FILE [--budget N] [--out DIR]
Add --batching to compare the same input with sibling batching disabled and enabled.
Run from a checkout built with cargo build --release --manifest-path engine/Cargo.toml --bin moga-gpu.
MOGA_GPU overrides the executable. The default seed is 1, count 6, shrink budget 6 per finding.
Index is zero-based. Replay defaults to no shrinking. Exit 0 for matching pixels (including work warnings),
1 for different pixels, 2 for an invalid case or incomplete check. See docs/ax/gpu.md.`;

export function compare(a: PNG, b: PNG) {
  if (a.width !== b.width || a.height !== b.height) throw new Error('Target sizes differ');
  let changed = 0,
    over1 = 0,
    worst = 0;
  let first: [number, number] | null = null;
  for (let i = 0; i < a.data.length; i += 4) {
    let delta = 0;
    for (let k = 0; k < 4; k++) delta = Math.max(delta, Math.abs(a.data[i + k]! - b.data[i + k]!));
    if (!delta) continue;
    first ??= [(i / 4) % a.width, Math.floor(i / 4 / a.width)];
    changed++;
    if (delta > 1) over1++;
    worst = Math.max(worst, delta);
  }
  return { changed, over1, worst, first };
}

type Work = {
  passes: number;
  batchedLayers?: number;
  clearPixels: number;
  loadPixels: number;
  storePixels: number;
  textureCount: number;
  textureBytes: number;
  allocations: number;
  reuses: number;
  mipChains: number;
  mipLevels: number;
  mipBindings: number;
};
type Frame = { n: number; items: number; work: Work };
type Draw = { size: [number, number]; adapter: { name: string; backend: string }; frames: Frame[] };
const counters: (keyof Omit<Work, 'batchedLayers'>)[] = [
  'passes',
  'clearPixels',
  'loadPixels',
  'storePixels',
  'textureCount',
  'textureBytes',
  'allocations',
  'reuses',
  'mipChains',
  'mipLevels',
  'mipBindings',
];
const natural = (n: number) => Number.isSafeInteger(n) && n >= 0;

export function validateDraw(report: Draw, from: number, to: number) {
  if (
    !report?.adapter?.backend ||
    !report.adapter.name ||
    !Array.isArray(report.size) ||
    report.size.length !== 2 ||
    !report.size.every((n) => natural(n) && n > 0)
  )
    throw new Error('Missing adapter or frame size');
  if (!Array.isArray(report.frames) || report.frames.length !== to - from + 1) throw new Error('Incomplete frame history');
  for (const [i, f] of report.frames.entries()) {
    if (f.n !== from + i || !natural(f.items) || f.items === 0) throw new Error('Unexpected or empty frame ' + (i + from));
    if (
      !f.work ||
      !counters.every((k) => natural(f.work[k])) ||
      (f.work.batchedLayers !== undefined && !natural(f.work.batchedLayers)) ||
      !f.work.passes ||
      !f.work.textureCount ||
      f.work.allocations + f.work.reuses !== f.work.textureCount
    )
      throw new Error('Invalid frame work. Rebuild moga-gpu with --observe support.');
  }
  return report.frames.at(-1)!;
}

// Two equivalent images with a doubled clear extent merit inspection, not a timing verdict.
export function classify(pixels: ReturnType<typeof compare>, a: number, b: number) {
  if (pixels.changed) return 'mismatch';
  if (b > a && b >= a * 2) return 'warning';
  return 'pass';
}

const save = (file: string, value: unknown) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
function draw(dir: string, side: string, plan: ReturnType<typeof materialize>['a'], media?: string, unbatched = false) {
  const src = path.join(dir, side + '.tsx'),
    out = path.join(dir, side);
  fs.writeFileSync(src, plan.source);
  for (const [name, text] of Object.entries(plan.files ?? {})) fs.writeFileSync(path.join(dir, name), text);
  const bin = process.env.MOGA_GPU || path.join(root, 'engine/target/release', process.platform === 'win32' ? 'moga-gpu.exe' : 'moga-gpu');
  const args = ['--source', src, '--json', '--observe', '--out', out, '--from', String(plan.from), '--to', String(plan.to)];
  if (unbatched) args.push('--no-layer-batching');
  if (media) args.push('--media', path.join(root, media));
  const raw = execFileSync(bin, args, { encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  const report: Draw = JSON.parse(raw);
  save(path.join(dir, side + '.json'), report);
  const frame = validateDraw(report, plan.from, plan.to);
  const png = PNG.sync.read(fs.readFileSync(path.join(out, String(plan.to).padStart(5, '0') + '.png')));
  if (png.width !== report.size[0] || png.height !== report.size[1]) throw new Error('PNG size does not match frame');
  return { png, frame, adapter: report.adapter };
}

export function check(c: GpuCase, dir: string, batching = false) {
  const plan = materialize(c);
  fs.mkdirSync(dir, { recursive: true });
  save(path.join(dir, 'case.json'), c);
  const same = c.family === 'slots' ? plan.b : plan.a;
  const a = draw(dir, 'a', batching ? same : plan.a, plan.media, batching),
    b = draw(dir, 'b', batching ? same : plan.b, plan.media);
  const absorbed = b.frame.work.batchedLayers;
  if (
    batching &&
    (a.frame.work.batchedLayers !== 0 ||
      absorbed === undefined ||
      a.frame.items !== b.frame.items ||
      a.frame.work.passes !== b.frame.work.passes + 2 * absorbed)
  )
    throw new Error('Inconsistent sibling batching counters');
  if (a.adapter.backend !== b.adapter.backend || a.adapter.name !== b.adapter.name) throw new Error('Adapter changed between draws');
  if (a.frame.n !== b.frame.n) throw new Error('Different target frames');
  const pixels = compare(a.png, b.png);
  const clears = [a.frame.work.clearPixels, b.frame.work.clearPixels] as const;
  const result = {
    status: classify(pixels, ...clears),
    ...(batching && { batchedLayers: absorbed, passes: [a.frame.work.passes, b.frame.work.passes] }),
    frame: a.frame.n,
    pixels,
    clearPixels: clears,
    textureCount: [a.frame.work.textureCount, b.frame.work.textureCount] as const,
    mipBindings: [a.frame.work.mipBindings, b.frame.work.mipBindings],
    adapter: a.adapter,
    dir,
  };
  save(path.join(dir, 'result.json'), result);
  return result;
}
type Result = ReturnType<typeof check>;

async function verify(c: GpuCase, dir: string, budget: number, batching: boolean) {
  const original = check(c, dir, batching);
  if (!budget || original.status === 'pass') return { original };
  // The same counterexample must survive a fresh pair of draws. Never shrink toward a process failure.
  const matches = (other: Result) => other.status === original.status && (original.pixels.over1 === 0 || other.pixels.over1 > 0);
  const reduced = await shrinkCase(
    c,
    async (candidate) => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-gpu-check-'));
      try {
        return matches(check(candidate, tmp, batching));
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    },
    budget,
  );
  if (JSON.stringify(reduced.value) === JSON.stringify(c)) return { original, attempts: reduced.attempts };
  const smaller = check(reduced.value, path.join(dir, 'reduced'), batching);
  if (!matches(smaller)) throw new Error('Reduced case did not reproduce on rerun');
  return { original, attempts: reduced.attempts, smaller };
}

export function integer(value: string | undefined, fallback: number, max: number, min = 0) {
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value) || Number(value) > max || Number(value) < min) throw new Error('Expected an integer between ' + min + ' and ' + max);
  return Number(value);
}
export async function run(args: string[]) {
  const { values: v } = parseArgs({
    args,
    options: {
      seed: { type: 'string' },
      count: { type: 'string' },
      index: { type: 'string' },
      out: { type: 'string' },
      budget: { type: 'string' },
      replay: { type: 'string' },
      batching: { type: 'boolean', default: false },
      help: { type: 'boolean' },
    },
  });
  if (v.help) {
    console.log(usage);
    return 0;
  }
  const replay = v.replay !== undefined;
  if (replay && (v.seed !== undefined || v.index !== undefined || v.count !== undefined)) throw new Error('Replay takes no seed, index or count');
  if (v.index !== undefined && v.count !== undefined) throw new Error('Choose --index or --count');
  const seed = integer(v.seed, 1, MAX_SEED),
    budget = integer(v.budget, replay ? 0 : 6, 128);
  const index = integer(v.index, 0, MAX_CASES - 1);
  const count = v.index === undefined ? integer(v.count, 6, MAX_CASES, 1) : 1;
  const cases = replay ? [parseCase(JSON.parse(fs.readFileSync(v.replay!, 'utf8')))] : generateCases(seed, index + count).slice(index);
  const base = path.resolve(v.out ?? path.join(root, 'out/gpu-verify'));
  fs.mkdirSync(base, { recursive: true });
  const dir = fs.mkdtempSync(path.join(base, 'run-'));
  const findings = [];
  let exit = 0;
  for (const [i, c] of cases.entries()) {
    const at = i + index;
    const target = path.join(dir, at + '-' + c.family);
    try {
      const result = await verify(c, target, budget, v.batching);
      if (result.original.status === 'mismatch') exit = 1;
      findings.push({ index: replay ? null : at, family: c.family, ...result, replay: path.join((result.smaller ?? result.original).dir, 'case.json') });
    } catch (error) {
      const summary = { status: 'error', dir, failedCase: target, error: error instanceof Error ? error.message : String(error), findings };
      save(path.join(dir, 'report.json'), summary);
      console.log(JSON.stringify(summary));
      return 2;
    }
  }
  const status = exit ? 'mismatch' : findings.some((f) => f.original.status === 'warning') ? 'warning' : 'pass';
  const summary = { status, batching: v.batching, seed: replay ? null : seed, budget, dir, findings };
  save(path.join(dir, 'report.json'), summary);
  console.log(JSON.stringify(summary));
  return exit;
}
if (import.meta.main) {
  try {
    process.exitCode = await run(process.argv.slice(2));
  } catch (error) {
    console.log(JSON.stringify({ status: 'error', error: error instanceof Error ? error.message : String(error) }));
    process.exitCode = 2;
  }
}
