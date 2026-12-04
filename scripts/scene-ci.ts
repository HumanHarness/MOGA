// Scene CI for the example projects: `moga ci` (lint with the render rules, key frames against the goldens, light and
// dark) for each project a change can reach, several at once. A change inside examples/<name>/ reaches that project; a
// change only to parts that never draw a frame (the Studio, the Hub, the web shell, the agent, MCP, tests, docs) reaches
// none; anything else (core, runtime, ops, tokens, packages, dependencies…) reaches all of them.
//   node scripts/scene-ci.ts            the projects changed since main (merge-base with origin/main, uncommitted included)
//   node scripts/scene-ci.ts --all      every project
//   node scripts/scene-ci.ts tobs depth  these projects
// --jobs <n> sets how many run at once (default: three quarters of the cores, at most 4: each one drives a Chromium).
import { execFileSync, spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..');
// the slowest first, so the last ones to finish are short (product-ui ~50 s, backgrounds ~30 s, tobs ~30 s alone)
export const PROJECTS = [
  'product-ui',
  'backgrounds',
  'tobs',
  'transitions',
  'kinetic-type',
  'data-motion',
  'callouts',
  'motion',
  'launch',
  'components',
  'depth',
];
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

function changedFiles(): string[] | null {
  const git = (...a: string[]) => execFileSync('git', a, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    const base = git('merge-base', 'HEAD', 'origin/main');
    const tracked = git('diff', '--name-only', base);
    const untracked = git('ls-files', '--others', '--exclude-standard');
    return [...tracked.split('\n'), ...untracked.split('\n')].filter(Boolean);
  } catch {
    return null;
  }
}

function runOne(project: string): Promise<{ project: string; ok: boolean; secs: number; out: string }> {
  const t0 = Date.now();
  return new Promise((done) => {
    const child = spawn(process.execPath, ['cli/moga.ts', 'ci', '--project', `examples/${project}`], { cwd: REPO });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => done({ project, ok: code === 0, secs: (Date.now() - t0) / 1000, out }));
  });
}

async function main() {
  const args = process.argv.slice(2);
  const j = args.indexOf('--jobs');
  const jobs = j >= 0 ? Math.max(1, Number(args[j + 1]) || 1) : Math.min(4, Math.max(1, Math.floor(os.availableParallelism() * 0.75)));
  const named = args.filter((a, k) => !a.startsWith('--') && args[k - 1] !== '--jobs');
  for (const p of named) if (!PROJECTS.includes(p)) throw new Error(`unknown project ${p} (one of ${PROJECTS.join(', ')})`);
  const files = args.includes('--all') || named.length ? null : changedFiles();
  const projects = named.length ? PROJECTS.filter((p) => named.includes(p)) : files ? reached(files) : PROJECTS;
  if (!projects.length) {
    console.log('scene-ci: no change reaches an example project, nothing to render');
    return;
  }
  const why = named.length ? 'named' : !files ? 'all' : projects === PROJECTS ? 'all: a change outside the examples' : 'changed';
  console.log(`scene-ci: ${projects.length} of ${PROJECTS.length} projects (${why}), ${jobs} at a time`);
  const t0 = Date.now();
  const queue = [...projects];
  const results: Awaited<ReturnType<typeof runOne>>[] = [];
  await Promise.all(
    Array.from({ length: Math.min(jobs, queue.length) }, async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const r = await runOne(p);
        console.log(`  ${r.ok ? '✓' : '✗'} ${r.project.padEnd(14)} ${r.secs.toFixed(1)}s`);
        results.push(r);
      }
    }),
  );
  const failed = results.filter((r) => !r.ok);
  for (const r of failed) console.log(`\n── ${r.project} (examples/${r.project}/out/ci/report.json) ──\n${r.out.trim()}`);
  console.log(`scene-ci: ${failed.length ? `${failed.length} failed` : 'all passed'} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  if (failed.length) process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
