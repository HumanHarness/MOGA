// `pnpm check`, the pre-push check: format, lint and types always, then each heavier step only when the change since
// main can reach it (scripts/changes.ts): the fast tests, Chromium and ffmpeg (doctor), the engine (moga-gpu), the render
// tests, scene CI, and the Studio's UI budget, seeded fuzz and heavy poster (pnpm ui:check).
// It prints what it ran, what it skipped and why, and how long each step took.
//   node scripts/check.ts        what the change reaches
//   node scripts/check.ts --all  every step, every example project
// A push must not wait on a hang or fail on a machine's hiccup, so each step has a time limit (a step past it is killed
// with everything it started, and the check names it), and a failing file is run once more: one that
// passes then is reported as flaky and does not fail the push; one that fails again does. Scene CI does the same per
// project (scripts/scene-ci.ts), and compares frames in a way another machine's text rendering does not move
// (ops/frame-diff.ts).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { changedFiles, reaches, reachesUi, SKIP } from './changes.ts';
import { PROJECTS, reached } from './scene-ci.ts';
import { testArgs, testFiles } from './tests.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const all = process.argv.includes('--all');
const files = all ? null : changedFiles();
const scenes = files ? reached(files) : PROJECTS;
const render = reaches(files, SKIP.render);
/** Whether the TSX format's Wasm (engine/format/dist) may be stale: its crate changed, and Rust is here to build it. */
const formatWasm = (!files || files.some((f) => f.startsWith('engine/format/') || f === 'engine/Cargo.lock')) && spawnSync('cargo', ['--version']).status === 0;
const MIN = 60_000;
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-check-'));

/** A package script of node tests (scripts/tests.ts and its list in test/lists/), split into node's flags and its test
 * files. */
function testScript(script: string): { flags: string[]; files: string[] } {
  const list = ({ test: 'fast', 'test:render': 'render' } as const)[script as 'test' | 'test:render'];
  if (!list) throw new Error(`check: ${script} is not a test list`);
  return { flags: testArgs(list, []), files: testFiles(list) };
}

/** Retry a whole file, since its tests can share setup and earlier steps. */
function testCmd(t: { flags: string[] }, files: string[], report: string): string[] {
  return [
    process.execPath,
    ...t.flags,
    '--test-reporter=spec',
    '--test-reporter-destination=stdout',
    '--test-reporter=junit',
    `--test-reporter-destination=${report}`,
    ...files,
  ];
}

const xml = (v: string) =>
  v
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
/** The tests a JUnit report says failed, with their files. */
function failedIn(report: string): { name: string; file: string }[] {
  let text = '';
  try {
    text = fs.readFileSync(report, 'utf8');
  } catch {
    return [];
  }
  const out: { name: string; file: string }[] = [];
  for (const m of text.matchAll(/<testcase ([^>]*)>/g)) {
    const a = Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]*)"/g)].map((x) => [x[1], xml(x[2])]));
    if ('failure' in a && a.name && a.file) out.push({ name: a.name, file: path.relative(REPO, a.file) });
  }
  return out;
}

type Step = { name: string; cmd: string[]; run: boolean; why?: string; limit: number; tests?: string };
const steps: Step[] = [
  { name: 'format', cmd: ['pnpm', 'fmt:check'], run: true, limit: 5 * MIN },
  { name: 'lint', cmd: ['pnpm', 'lint'], run: true, limit: 5 * MIN },
  { name: 'types', cmd: ['pnpm', 'typecheck'], run: true, limit: 5 * MIN },
  // what CI's format job holds the committed Wasm to (scripts/format-wasm.ts): built again, it must be the same bytes
  {
    name: 'format Wasm',
    cmd: ['node', 'scripts/format-wasm.ts', '--check'],
    run: formatWasm,
    why: 'engine/format did not change, or there is no Rust here',
    limit: 10 * MIN,
  },
  {
    name: 'tests',
    cmd: [],
    tests: 'test',
    run: reaches(files, SKIP.test),
    why: 'only docs, Markdown at the top, hooks or workflows changed',
    limit: 10 * MIN,
  },
  // a first download of Chromium on a slow network takes a while
  { name: 'doctor', cmd: ['node', 'cli/moga.ts', 'doctor', '--fix'], run: render || scenes.length > 0, why: 'nothing renders', limit: 15 * MIN },
  // A TSX composition is drawn only by moga-gpu (#1497), and MCP converts the project it opens to TSX, so what renders
  // needs it built from this checkout: missing, the render tests fail with ENOENT; older than engine/, they test a
  // stale engine. Cargo builds only what changed, so an engine already up to date costs a second (#1714).
  {
    name: 'engine',
    cmd: ['cargo', 'build', '--release', '--bin', 'moga-gpu', '--manifest-path', 'engine/Cargo.toml'],
    run: render || scenes.length > 0,
    why: 'nothing renders',
    limit: 20 * MIN,
  },
  {
    name: 'render tests',
    cmd: [],
    tests: 'test:render',
    run: render,
    why: 'no change reaches the render tests',
    limit: 15 * MIN,
  },
  // scene-ci.ts limits each project and runs a failed one again itself
  {
    name: 'scene CI',
    cmd: ['node', 'scripts/scene-ci.ts', ...(all ? ['--all'] : [])],
    run: scenes.length > 0,
    why: 'no change reaches an example project',
    limit: 20 * MIN,
  },
  // the web Studio in a real browser, held to bench/ui-perf.json: the regressions a person feels (a drag that asks for
  // work on every move, memory that climbs) before they reach a PR
  {
    name: 'UI perf',
    cmd: ['pnpm', 'ui:check', '--steps', all ? '400' : '80'],
    run: reachesUi(files),
    why: 'no change reaches the Studio or the web version',
    limit: 75 * MIN,
  },
];

/** Runs a command with the terminal as its output; past `limit` ms it is killed with every process it started. */
function run(cmd: string[], limit: number): Promise<{ code: number; timedOut: boolean }> {
  return new Promise((done) => {
    const win = process.platform === 'win32';
    // its own process group, so a kill reaches the pnpm, node and Chromium processes below it
    // pnpm is a .cmd on Windows, which only a shell starts; node itself is started directly (its path may have spaces)
    const child = spawn(cmd[0], cmd.slice(1), { cwd: REPO, stdio: 'inherit', shell: win && cmd[0] === 'pnpm', detached: !win });
    let timedOut = false;
    const kill = (sig: NodeJS.Signals) => {
      try {
        if (win) spawn('taskkill', ['/pid', String(child.pid), '/t', '/f']);
        else process.kill(-child.pid!, sig);
      } catch {
        // already gone
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill('SIGTERM');
      setTimeout(() => kill('SIGKILL'), 5000).unref();
    }, limit);
    // Ctrl-C on the push stops the step too
    const stop = () => kill('SIGTERM');
    process.once('SIGINT', stop);
    // a program that is not installed (cargo without Rust) fails the step by its name instead of throwing
    child.on('error', (e) => console.log(`\ncheck: ${cmd[0]}: ${e.message}`));
    child.on('close', (code) => {
      clearTimeout(timer);
      process.off('SIGINT', stop);
      done({ code: timedOut ? 124 : (code ?? 1), timedOut });
    });
  });
}

const t0 = Date.now();
const done: string[] = [];
for (const s of steps) {
  if (!s.run) {
    done.push(`  – ${s.name.padEnd(13)} skipped: ${s.why}`);
    continue;
  }
  const t = Date.now();
  let r: { code: number; timedOut: boolean };
  let note = '';
  if (!s.tests) r = await run(s.cmd, s.limit);
  else {
    const ts = testScript(s.tests);
    const first = path.join(scratch, `${s.tests}-1.xml`);
    r = await run(testCmd(ts, ts.files, first), s.limit);
    const failed = r.code !== 0 && !r.timedOut ? failedIn(first) : [];
    if (r.code !== 0 && !r.timedOut) {
      // A wrapper such as test/slow-test.ts gets reported as the test's file by Node. Running just that file
      // executes no assertions. Retry the suite when JUnit cannot identify the actual test entry point.
      const targeted = failed.length > 0 && failed.every((f) => ts.files.includes(f.file));
      const files = [...new Set(failed.map((f) => f.file))];
      console.log(
        `\ncheck: ${s.name}: ${failed.length ? failed.map((f) => `${f.file} › ${f.name}`).join('; ') : 'a test file'} failed; running ${targeted ? 'the affected files' : 'the whole suite'} once more to tell a flaky test from a real failure\n`,
      );
      const again = path.join(scratch, `${s.tests}-2.xml`);
      r = await run(testCmd(ts, targeted ? files : ts.files, again), s.limit);
      if (r.code === 0)
        note = ` (flaky, failed once and passed on a second run: ${failed.length ? failed.map((f) => `${f.file} › ${f.name}`).join('; ') : 'see above'})`;
    }
  }
  const secs = ((Date.now() - t) / 1000).toFixed(1);
  done.push(`  ${r.code === 0 ? '✓' : '✗'} ${s.name.padEnd(13)} ${secs}s${r.timedOut ? ` timed out after ${s.limit / MIN} min (killed)` : ''}${note}`);
  if (r.code !== 0) {
    console.log(`\ncheck: ${s.name} ${r.timedOut ? `hung: still running after ${s.limit / MIN} min, killed` : 'failed'}\n${done.join('\n')}`);
    fs.rmSync(scratch, { recursive: true, force: true });
    process.exit(r.code);
  }
}
fs.rmSync(scratch, { recursive: true, force: true });
console.log(
  `\ncheck: passed in ${((Date.now() - t0) / 1000).toFixed(1)}s${files ? ` (${files.length} files changed since the branch this grew from, scripts/changes.ts localBase)` : ''}\n${done.join('\n')}`,
);
