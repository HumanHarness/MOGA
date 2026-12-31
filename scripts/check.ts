// `pnpm check`, the pre-push check: format, lint and types always, then each heavier step only when the change since
// main can reach it (scripts/changes.ts): the fast tests, Chromium and ffmpeg, the engine (moga-gpu), the render
// tests, scene CI, and the Studio's UI budget, seeded fuzz and heavy poster (pnpm ui:check). Of the fast tests, a change
// confined to tests nothing else uses runs only those (scripts/check-scope.ts).
// It prints what it ran, what it skipped and why, and how long each step took.
//   node scripts/check.ts        what the change reaches
//   node scripts/check.ts --all  every step, every example project
// A push must not wait on a hang or fail on a machine's hiccup, so each step has a time limit (a step past it is killed
// with everything it started, and the check names it; a test suite whose tests still finish has up to three times it),
// and a failing file is run once more: one that passes then is reported as flaky and does not fail the push; one that
// fails again does. Scene CI does the same per project (scripts/scene-ci.ts), and compares frames in a way another
// machine's text rendering does not move (ops/frame-diff.ts).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { changedFiles } from './changes.ts';
import { checkout, checkScope } from './check-scope.ts';
import { PROJECTS, reached } from './scene-ci.ts';
import { parallelChecks, testGroups, runChecks, type CheckLane } from './check-plan.ts';
import { holdBadPorts } from './hold-ports.ts';
import { remaining, retryBatches, retryPlan } from './check-report.ts';
import { testArgs, testFiles } from './tests.ts';
import { watchTests } from './watch-tests.ts';

// Nothing a check starts opens a Finder, Explorer or folder window on the person's screen (ops/reveal.ts).
process.env.MOGA_FILE_MANAGER = 'off';

const REPO = path.resolve(import.meta.dirname, '..');
const all = process.argv.includes('--all');
const files = all ? null : changedFiles();
const scenes = files ? reached(files) : PROJECTS;
// what of the test suites the change reaches: one confined to tests nothing else uses runs only those
const scope = checkScope(files, checkout());
const { render } = scope;
// moga-gpu as the engine-asking tests find it (ops/engine-render.ts engineBinary, without MOGA_GPU)
const built = fs.existsSync(path.join(REPO, 'engine/target/release', process.platform === 'win32' ? 'moga-gpu.exe' : 'moga-gpu'));
const fastRuns = scope.fast.length > 0;
const parallel = parallelChecks(os.availableParallelism(), Math.min(os.totalmem(), process.constrainedMemory() || Infinity));
const whole = testGroups(testFiles('fast'), testFiles('render'), parallel);
const groups = scope.narrowed ? testGroups(scope.fast, testFiles('render'), parallel) : whole;
const MIN = 60_000;
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-check-'));

type Suite = keyof typeof groups;
function testScript(script: Suite): { flags: string[]; files: string[] } {
  const list = script === 'fast' || script === 'walk' ? 'fast' : 'render';
  const files = groups[script];
  const budget = { fast: groups.walk.length ? 5 : 6, walk: 1, render: 3 };
  const workers = Math.min(budget[script], Math.max(1, os.availableParallelism() - 1));
  return { flags: [...testArgs(list, []), `--test-concurrency=${workers}`], files };
}

/** Retry a whole file, since its tests can share setup and earlier steps. */
function testCmd(t: { flags: string[] }, files: string[], report: string): string[] {
  return [
    process.execPath,
    ...t.flags,
    '--test-reporter=spec',
    '--test-reporter-destination=stdout',
    '--test-reporter=./scripts/check-report.ts',
    `--test-reporter-destination=${report}`,
    ...files,
  ];
}

type Step = { lane?: CheckLane; name: string; cmd: string[]; run: boolean; why?: string; limit: number; tests?: Suite };
function suite(name: string, tests: Suite, run: boolean, why: string, minutes: number): Step[] {
  if (!whole[tests].length) return [];
  if (!groups[tests].length) return [{ name, lane: tests, cmd: [], run: false, why: 'only tests that nothing else uses changed', limit: 0 }];
  return [{ name, lane: tests, cmd: [], tests, run, why, limit: minutes * MIN }];
}
const fastChecks = [fastRuns, 'only docs, Markdown at the top, hooks or workflows changed', 10] as const;
const renderChecks = [render, 'no change reaches the render tests', 15] as const;
const steps: Step[] = [
  // the TSX format's Wasm the tests and types read (engine/format/dist), built again when engine/format changed since: a hash when not
  { name: 'format Wasm', cmd: ['node', 'scripts/format-wasm.ts'], run: true, limit: 10 * MIN },
  { name: 'format', cmd: ['pnpm', 'fmt:check'], run: true, limit: 5 * MIN },
  { name: 'lint', cmd: ['pnpm', 'lint'], run: true, limit: 5 * MIN },
  { name: 'types', cmd: ['pnpm', 'typecheck'], run: true, limit: 5 * MIN },
  // A TSX composition is drawn only by moga-gpu (#1497), and MCP converts the project it opens to TSX, so what renders
  // needs it built from this checkout: missing, the render tests fail with ENOENT; older than engine/, they test a
  // stale engine. Cargo builds only what changed, so an engine already up to date costs a second (#1714). The fast
  // tests that ask the engine (axis handles, orbit under the cursor, viewpoints) run when one is built and skip when
  // none is: one built here is brought up to date before them, or a change that reaches no render test tests it stale.
  {
    name: 'engine',
    cmd: ['cargo', 'build', '--release', '--bin', 'moga-gpu', '--manifest-path', 'engine/Cargo.toml'],
    run: render || scenes.length > 0 || (built && fastRuns),
    why: 'nothing renders, and no moga-gpu built here for the fast tests',
    limit: 20 * MIN,
  },
  ...suite('tests', 'fast', ...fastChecks),
  ...suite('key walk', 'walk', ...fastChecks),
  // a first download of Chromium on a slow network takes a while (the tests of the web version open it)
  {
    name: 'Chromium',
    cmd: ['pnpm', 'exec', 'playwright', 'install', '--only-shell', 'chromium'],
    run: render || scenes.length > 0,
    why: 'nothing renders',
    limit: 15 * MIN,
  },
  // and the program a <Denoise> runs (ops/denoise.ts), which the render tests' sound effects use
  {
    name: 'denoise',
    cmd: ['cargo', 'build', '--release', '-p', 'moga-denoise', '--manifest-path', 'engine/Cargo.toml'],
    run: render,
    why: 'nothing renders',
    limit: 20 * MIN,
  },
  // the engine's browser build, which the render tests of the web version load. Git does not carry it, so on a machine
  // that never built it, or built it before the engine changed, they failed at the very end of the check. Cargo builds
  // only what changed.
  {
    name: 'engine for the browser',
    cmd: ['node', 'scripts/engine-wasm.ts'],
    run: render,
    why: 'nothing renders',
    limit: 20 * MIN,
  },
  ...suite('render tests', 'render', ...renderChecks),
  // Start scenes as the key walk frees a worker. Bound concurrent browsers
  // while render tests and UI checks may still be active.
  // scene-ci.ts limits each project and runs a failed one again itself
  {
    name: 'scene CI',
    lane: 'walk',
    cmd: ['node', 'scripts/scene-ci.ts', ...(parallel && render ? ['--jobs', '2'] : []), ...(all ? ['--all'] : [])],
    run: scenes.length > 0,
    why: 'no change reaches an example project',
    limit: 20 * MIN,
  },
  // the web Studio in a real browser, held to bench/ui-perf.json: the regressions a person feels (a drag that asks for
  // work on every move, memory that climbs) before they reach a PR
  {
    name: 'UI perf',
    lane: 'ui',
    cmd: ['pnpm', 'ui:check', '--steps', all ? '400' : '80'],
    run: scope.ui,
    why: 'no change reaches the Studio or the web version',
    limit: 75 * MIN,
  },
];

/** Kill a stalled step and its children. A test suite has longer while its tests still finish (`progress`, its report):
 * how long they take in all follows the computer, not whether one hangs. */
function run(cmd: string[], limit: number, progress?: string[], start = Date.now()): Promise<{ code: number; timedOut: boolean }> {
  return new Promise((done) => {
    const win = process.platform === 'win32';
    // its own process group, so a kill reaches the pnpm, node and Chromium processes below it
    // pnpm is a .cmd on Windows, which only a shell starts; node itself is started directly (its path may have spaces)
    const child = spawn(cmd[0], cmd.slice(1), { cwd: REPO, stdio: 'inherit', shell: win && cmd[0] === 'pnpm', detached: !win });
    // twice what CI gives a fast file: other work may share this computer
    const watched = progress && child.pid ? watchTests(child.pid, 10 * MIN) : undefined;
    let timedOut = false;
    const kill = (sig: NodeJS.Signals) => {
      try {
        if (win) spawn('taskkill', ['/pid', String(child.pid), '/t', '/f']);
        else process.kill(-child.pid!, sig);
      } catch {
        // already gone
      }
    };
    let timer = setTimeout(expire, Math.max(1, start + limit - Date.now()));
    function expire() {
      if (progress) {
        let last = start;
        for (const file of progress) {
          const report = fs.statSync(file, { throwIfNoEntry: false });
          if (report?.size) last = Math.max(last, report.mtimeMs);
        }
        const left = remaining(start, Date.now(), last, limit);
        if (left > 0) {
          console.log(`check: tests are still finishing, checking again in ${Math.ceil(left / 1000)}s`);
          timer = setTimeout(expire, left);
          return;
        }
      }
      timedOut = true;
      kill('SIGTERM');
      setTimeout(() => kill('SIGKILL'), 5000).unref();
    }
    // Ctrl-C on the push stops the step too
    const stop = () => {
      interrupted = true;
      kill('SIGTERM');
    };
    process.once('SIGINT', stop);
    // a program that is not installed (cargo without Rust) fails the step by its name instead of throwing
    child.on('error', (e) => console.log(`\ncheck: ${cmd[0]}: ${e.message}`));
    child.on('close', (code) => {
      clearTimeout(timer);
      process.off('SIGINT', stop);
      const over = watched?.stop();
      done({ code: interrupted ? 130 : timedOut ? 124 : over ? 1 : (code ?? 1), timedOut });
    });
  });
}

let interrupted = false;
await holdBadPorts();
if (scope.narrowed)
  console.log(
    `check: only tests that nothing else uses changed: ${scope.fast.length} of ${testFiles('fast').length} fast test files run\n  ${scope.fast.join('\n  ')}`,
  );
const t0 = Date.now();
const done: string[] = [];
async function check(s: Step) {
  if (!s.run) {
    done.push(`  – ${s.name.padEnd(13)} skipped: ${s.why}`);
    return 0;
  }
  console.log('check: starting ' + s.name);
  const t = Date.now();
  let r: { code: number; timedOut: boolean };
  let note = '';
  if (!s.tests) r = await run(s.cmd, s.limit);
  else {
    const ts = testScript(s.tests);
    const first = path.join(scratch, `${s.tests}-1.json`);
    r = await run(testCmd(ts, ts.files, first), s.limit, [first]);
    const plan = r.timedOut || interrupted ? { pending: [], drain: [] } : retryPlan(first, ts.files, r.code);
    const { pending } = plan;
    if (pending.length) {
      const which = pending.length === ts.files.length ? 'the whole suite' : pending.join(', ');
      const reason = r.code === 0 ? 'incomplete report' : 'test failure';
      console.log(`\ncheck: ${s.name}: ${reason}, running ${which} once more\n`);
      // Only entries missing their summary need to drain. Other files may leave handles open.
      // Both batches share the retry's inactivity window and absolute deadline.
      const start = Date.now();
      const reports: string[] = [];
      for (const batch of retryBatches(plan, ts.flags)) {
        const again = path.join(scratch, `${s.tests}-retry-${reports.length}.json`);
        reports.push(again);
        r = await run(testCmd(batch, batch.files, again), s.limit, reports, start);
        if (r.code !== 0) break;
        const missing = retryPlan(again, batch.files, r.code).pending;
        if (missing.length) {
          console.error(`check: no successful result after retry for ${missing.join(', ')}`);
          r.code = 1;
          break;
        }
      }
      if (r.code === 0) note = ` (${reason}, passed on a second run: ${which})`;
    }
  }
  const secs = ((Date.now() - t) / 1000).toFixed(1);
  done.push(`  ${r.code === 0 ? '✓' : '✗'} ${s.name.padEnd(13)} ${secs}s${r.timedOut ? ` timed out (killed)` : ''}${note}`);
  return r.code;
}

try {
  const code = await runChecks(steps, parallel, check, () => interrupted);
  const seconds = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(
    `\ncheck: ${code ? 'failed' : 'passed'} in ${seconds}s${files ? ` (${files.length} files changed since the branch this grew from, scripts/changes.ts localBase)` : ''}\n${done.join('\n')}`,
  );
  process.exitCode = code;
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
