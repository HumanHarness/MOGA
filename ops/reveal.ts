// Showing a file in the system's file manager (FR4): Finder selects it (open -R), Explorer selects it (/select),
// elsewhere its folder opens (xdg-open). This is the only place MOGA opens a file manager window.
//
// MOGA_FILE_MANAGER=off keeps the window shut: the command is kept in `held` instead of started. test/home.ts and
// scripts/check.ts set it for everything they start (`moga serve`, the Studio), and a run under `node --test`
// (NODE_TEST_CONTEXT) or CI counts as off too, so tests, `pnpm check` or a UI fuzz on a person's computer never open
// Finder, Explorer or a folder window on it.
import { spawn } from 'node:child_process';
import path from 'node:path';

/** The command that shows `file` on `platform`. */
export function revealCommand(file: string, platform: NodeJS.Platform = process.platform): [string, string[]] {
  return platform === 'darwin' ? ['open', ['-R', file]] : platform === 'win32' ? ['explorer.exe', [`/select,"${file}"`]] : ['xdg-open', [path.dirname(file)]];
}

/** No person is waiting for a window. */
const shut = (env: NodeJS.ProcessEnv = process.env) => env.MOGA_FILE_MANAGER === 'off' || !!env.NODE_TEST_CONTEXT || !!env.CI;

/** Commands not started because the file manager is shut, newest last: what a test checks instead of a window. */
export const held: [string, string[]][] = [];

/** Shows `file` in the file manager. Never waits for it and never fails: a missing file manager is not an error. */
export function reveal(file: string): void {
  const [cmd, args] = revealCommand(file);
  if (shut()) {
    held.push([cmd, args]);
    return;
  }
  spawn(cmd, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: process.platform === 'win32' })
    .on('error', () => {})
    .unref();
}
