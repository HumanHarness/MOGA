// Showing a file in the system's file manager (FR4): Finder selects it (open -R), Explorer selects it (/select),
// elsewhere its folder opens (xdg-open). This is the only place MOGA opens a file manager window.
//
// MOGA_FILE_MANAGER=off keeps the window shut: the command is kept in `held` instead of started. test/home.ts sets it for
// every test and everything a test starts (`moga serve`, the Studio), so running tests, `pnpm check` or a UI fuzz on a
// person's computer never opens Finder, Explorer or a folder window on it.
import { spawn } from 'node:child_process';
import path from 'node:path';

/** The command that shows `file` on `platform`. */
export function revealCommand(file: string, platform: NodeJS.Platform = process.platform): [string, string[]] {
  return platform === 'darwin' ? ['open', ['-R', file]] : platform === 'win32' ? ['explorer.exe', [`/select,"${file}"`]] : ['xdg-open', [path.dirname(file)]];
}

/** Commands not started because MOGA_FILE_MANAGER is off, newest last: what a test checks instead of a window. */
export const held: [string, string[]][] = [];

/** Shows `file` in the file manager. Never waits for it and never fails: a missing file manager is not an error. */
export function reveal(file: string): void {
  const [cmd, args] = revealCommand(file);
  if (process.env.MOGA_FILE_MANAGER === 'off') {
    held.push([cmd, args]);
    return;
  }
  spawn(cmd, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: process.platform === 'win32' })
    .on('error', () => {})
    .unref();
}
