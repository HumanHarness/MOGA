// `pnpm check`, the pre-push check: format, lint and types always, then each heavier step only when the change since
// main can reach it (scripts/changes.ts): the fast tests, Chromium and ffmpeg (doctor), the render tests and scene CI.
// It prints what it ran, what it skipped and why, and how long each step took.
//   node scripts/check.ts        what the change reaches
//   node scripts/check.ts --all  every step, every example project
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { changedFiles, reaches, SKIP } from './changes.ts';
import { PROJECTS, reached } from './scene-ci.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const all = process.argv.includes('--all');
const files = all ? null : changedFiles();
const scenes = files ? reached(files) : PROJECTS;
const render = reaches(files, SKIP.render);
const steps: { name: string; cmd: string[]; run: boolean; why?: string }[] = [
  { name: 'format', cmd: ['pnpm', 'fmt:check'], run: true },
  { name: 'lint', cmd: ['pnpm', 'lint'], run: true },
  { name: 'types', cmd: ['pnpm', 'typecheck'], run: true },
  { name: 'tests', cmd: ['pnpm', 'test'], run: reaches(files, SKIP.test), why: 'only docs, Markdown at the top, hooks or workflows changed' },
  { name: 'doctor', cmd: ['node', 'cli/moga.ts', 'doctor', '--fix'], run: render || scenes.length > 0, why: 'nothing renders' },
  { name: 'render tests', cmd: ['pnpm', 'test:render'], run: render, why: 'no change reaches the render tests' },
  { name: 'scene CI', cmd: ['node', 'scripts/scene-ci.ts', ...(all ? ['--all'] : [])], run: scenes.length > 0, why: 'no change reaches an example project' },
];
const t0 = Date.now();
const done: string[] = [];
for (const s of steps) {
  if (!s.run) {
    done.push(`  – ${s.name.padEnd(13)} skipped: ${s.why}`);
    continue;
  }
  const t = Date.now();
  const r = spawnSync(s.cmd[0], s.cmd.slice(1), { cwd: REPO, stdio: 'inherit', shell: process.platform === 'win32' });
  done.push(`  ${r.status === 0 ? '✓' : '✗'} ${s.name.padEnd(13)} ${((Date.now() - t) / 1000).toFixed(1)}s`);
  if (r.status !== 0) {
    console.log(`\ncheck: ${s.name} failed\n${done.join('\n')}`);
    process.exit(r.status ?? 1);
  }
}
console.log(`\ncheck: passed in ${((Date.now() - t0) / 1000).toFixed(1)}s${files ? ` (${files.length} files changed since main)` : ''}\n${done.join('\n')}`);
