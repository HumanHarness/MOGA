// Scene CI for the example projects: `moga ci` (lint with the render rules, key frames against the goldens, light and
// dark) for each project a change can reach, several at once. A change inside examples/<name>/ reaches that project; a
// change only to parts that never draw a frame (the Studio, the Hub, the web shell, the agent, MCP, tests, docs) reaches
// none; anything else (core, runtime, ops, tokens, packages, dependencies…) reaches all of them.
//   node scripts/scene-ci.ts            the projects changed since the branch this grew from (main or origin/feature/*: scripts/changes.ts localBase, uncommitted included)
//   node scripts/scene-ci.ts --all      every project
//   node scripts/scene-ci.ts tobs depth  these projects
// --jobs <n> sets how many run at once (default: three quarters of the cores, at most 4: each one drives a Chromium).
// A project still running after --timeout <minutes> (default 5; the slowest takes about a minute alone) is killed with
// its Chromium and counts as failed, so a hang never holds a push. A project that fails is run once more on its own
// (a crash or a timeout on a busy machine); it passes only if that run passes, and is then reported as flaky. Frames
// are compared so that another machine's text rendering does not fail them (ops/frame-diff.ts), so a visual diff
// fails both runs.
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { changedFiles } from './changes.ts';

const REPO = path.resolve(import.meta.dirname, '..');
// the slowest first, so the last ones to finish are short (backgrounds ~30 s, tobs ~30 s alone)
export const PROJECTS = ['backgrounds', 'tobs', 'transitions', 'kinetic-type', 'data-motion', 'callouts', 'motion', 'launch', 'components', 'depth'];
/** Projects with an `<Html>` page, drawn only by a moga-gpu built with CEF: checked when named, as CI's `cef` job does. */
export const PAGES = ['product-ui'];
// paths whose changes cannot change what a project renders or what its lint says
const NO_FRAMES = [/\.md$/, /^docs\//, /^studio\//, /^hub\//, /^web\//, /^agent\//, /^mcp\//, /^test\//, /^bench\//, /^\.github\//, /^\.githooks\//];

/** The projects a change to these files reaches. */
export function reached(files: string[]): string[] {
  const out = new Set<string>();
  for (const f of files) {
    const m = /^examples\/([^/]+)\//.exec(f);
    if (m) {
      if (PROJECTS.includes(m[1])) out.add(m[1]);
      continue;
    }
    if (NO_FRAMES.some((r) => r.test(f))) continue;
    return PROJECTS;
  }
  return PROJECTS.filter((p) => out.has(p));
}

type Result = { project: string; ok: boolean; secs: number; out: string; timedOut: boolean; flaky?: boolean };

function runOne(project: string, limit: number): Promise<Result> {
  const t0 = Date.now();
  return new Promise((done) => {
    const win = process.platform === 'win32';
    // its own process group, so a kill on timeout reaches the Chromium it drives
    const child = spawn(process.execPath, ['--import', './scripts/compile-cache.ts', 'cli/moga.ts', 'ci', '--project', `examples/${project}`], {
      cwd: REPO,
      detached: !win,
      // some examples are still in JSON, whose pipeline is off by default (ops/chromium.ts)
      env: { ...process.env, MOGA_JSON_STAGE: '1' },
    });
    let out = '';
    let timedOut = false;
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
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
      out += `\nscene-ci: ${project} still running after ${limit / 60_000} min, killed\n`;
      kill('SIGTERM');
      setTimeout(() => kill('SIGKILL'), 5000).unref();
    }, limit);
    const stop = () => kill('SIGTERM');
    process.once('SIGINT', stop);
    child.on('close', (code) => {
      clearTimeout(timer);
      process.off('SIGINT', stop);
      done({ project, ok: code === 0 && !timedOut, secs: (Date.now() - t0) / 1000, out, timedOut });
    });
  });
}

async function main() {
  const args = process.argv.slice(2);
  const j = args.indexOf('--jobs');
  const jobs = j >= 0 ? Math.max(1, Number(args[j + 1]) || 1) : Math.min(4, Math.max(1, Math.floor(os.availableParallelism() * 0.75)));
  const tm = args.indexOf('--timeout');
  const limit = (tm >= 0 ? Math.max(0.1, Number(args[tm + 1]) || 5) : 5) * 60_000;
  const named = args.filter((a, k) => !a.startsWith('--') && args[k - 1] !== '--jobs' && args[k - 1] !== '--timeout');
  const known = [...PROJECTS, ...PAGES];
  for (const p of named) if (!known.includes(p)) throw new Error(`unknown project ${p} (one of ${known.join(', ')})`);
  const files = args.includes('--all') || named.length ? null : changedFiles();
  const projects = named.length ? known.filter((p) => named.includes(p)) : files ? reached(files) : PROJECTS;
  if (!projects.length) {
    console.log('scene-ci: no change reaches an example project, nothing to render');
    return;
  }
  const why = named.length ? 'named' : !files ? 'all' : projects === PROJECTS ? 'all: a change outside the examples' : 'changed';
  console.log(`scene-ci: ${projects.length} of ${PROJECTS.length} projects (${why}), ${jobs} at a time`);
  const t0 = Date.now();
  const queue = [...projects];
  const results: Result[] = [];
  await Promise.all(
    Array.from({ length: Math.min(jobs, queue.length) }, async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const r = await runOne(p, limit);
        console.log(`  ${r.ok ? '✓' : '✗'} ${r.project.padEnd(14)} ${r.secs.toFixed(1)}s${r.timedOut ? ' (timed out)' : ''}`);
        results.push(r);
      }
    }),
  );
  // a failed project once more, alone, so a machine busy with the others does not fail it
  for (const [k, r] of results.entries()) {
    if (r.ok) continue;
    console.log(`scene-ci: ${r.project} failed; running it once more on its own`);
    const again = await runOne(r.project, limit);
    console.log(
      `  ${again.ok ? '✓' : '✗'} ${r.project.padEnd(14)} ${again.secs.toFixed(1)}s${again.ok ? ' (flaky: failed once, then passed)' : again.timedOut ? ' (timed out)' : ''}`,
    );
    results[k] = again.ok ? { ...again, flaky: true } : { ...again, out: `${r.out.trim()}\n\n── run again ──\n${again.out.trim()}` };
  }
  const flaky = results.filter((r) => r.flaky);
  if (flaky.length) console.log(`scene-ci: flaky, passed on a second run: ${flaky.map((r) => r.project).join(', ')}`);
  const failed = results.filter((r) => !r.ok);
  for (const r of failed) console.log(`\n── ${r.project} (examples/${r.project}/out/ci/report.json) ──\n${r.out.trim()}`);
  console.log(`scene-ci: ${failed.length ? `${failed.length} failed` : 'all passed'} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  if (failed.length) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
