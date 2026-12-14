// Full local UI check, also run by pnpm check on affected changes.
//   pnpm ui:check [--steps 400]
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const REPO = path.resolve(import.meta.dirname, '..');
const stepsFlag = process.argv.indexOf('--steps');
const steps = stepsFlag === -1 ? 400 : Number(process.argv[stepsFlag + 1]);
if (!Number.isSafeInteger(steps) || steps < 1) {
  console.error('usage: pnpm ui:check [--steps <positive integer>]');
  process.exit(2);
}
const run = (cmd: string, args: string[]) => spawnSync(cmd, args, { cwd: REPO, stdio: 'inherit', shell: process.platform === 'win32' }).status ?? 1;

for (const [tool, flag] of [
  ['nsh', '--version'],
  ['ffmpeg', '-version'],
] as const) {
  if (spawnSync(tool, [flag], { stdio: 'ignore', shell: process.platform === 'win32' }).status !== 0) {
    console.error(`ui-check: install ${tool} and put it on PATH, then rerun pnpm ui:check`);
    process.exit(1);
  }
}
for (const args of [
  ...(process.env.CHROMIUM ? [] : [['exec', 'playwright', 'install', '--only-shell', 'chromium']]),
  ['web:build'],
  ['ui:budget'],
  ['ui:fuzz', '--seed', '1', '--steps', String(steps), '--every', '20'],
  // the TSX panels at 200 nodes in a layer (docs/decisions/nodes.md TB15); the graph view stays shut here until a pick in
  // it at 200 boxes answers within a frame budget (the nightly run, .github/workflows/ui-fuzz.yml, takes it in)
  ['ui:fuzz', '--nodes', '--seed', '1', '--steps', String(Math.min(steps, 60)), '--every', '20', '--without', 'open-graph'],
  ['ui:heavy'],
]) {
  const code = run('pnpm', args);
  if (code !== 0) {
    console.error(`ui-check: failed. Rerun: pnpm ${args.join(' ')}`);
    process.exit(code);
  }
}
