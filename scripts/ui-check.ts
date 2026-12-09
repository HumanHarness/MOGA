// The Studio's UI performance, as `pnpm check` runs it before a push when a change reaches the Studio or the web
// version (scripts/changes.ts UI): the web version built, then the budget (scripts/ui-budget.ts), a short fuzz with a
// fixed seed (scripts/ui-fuzz.ts) and the heavy poster (scripts/ui-heavy.ts, which needs ffmpeg), as GitHub CI's ui-perf
// job runs them. Without NSH (it builds the Studio) it says so
// and passes: CI runs them anyway.
//   node scripts/ui-check.ts [--steps 40]
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1]! : d;
};
const run = (cmd: string, args: string[]) => spawnSync(cmd, args, { cwd: REPO, stdio: 'inherit', shell: process.platform === 'win32' }).status ?? 1;

if (spawnSync('nsh', ['--version'], { stdio: 'ignore', shell: process.platform === 'win32' }).status !== 0) {
  console.log('ui-check: skipped, NSH is not installed here (https://nsh.dev); GitHub CI runs the UI budget and fuzz');
  process.exit(0);
}
for (const [cmd, args] of [
  ['pnpm', ['web:build']],
  [process.execPath, ['scripts/ui-budget.ts']],
  [process.execPath, ['scripts/ui-fuzz.ts', '--seed', '1', '--steps', arg('--steps', '40'), '--every', '20']],
  ...(spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0 ? [[process.execPath, ['scripts/ui-heavy.ts']] as const] : []),
] as const) {
  const code = run(cmd, [...args]);
  if (code !== 0) process.exit(code);
}
