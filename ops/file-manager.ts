// Showing a file in the system's file manager opens a window on the screen of the computer MOGA runs on. Only a
// person sitting at it asked for that window. A test, a check, CI or an agent verifying a change runs on the
// person's own computer too, so every window it opened landed in front of them (Finder, Explorer, a file manager on
// Linux), one per run. Those runs mark themselves unattended and never open one: the operation still checks the path
// and answers as it would, so what they test is the same.
import { spawn } from 'node:child_process';
import path from 'node:path';

/** No person is waiting for a window: a test (node:test, test/home.ts), CI, or a run that set MOGA_UNATTENDED=1. */
export const unattended = (env: NodeJS.ProcessEnv = process.env) => !!(env.MOGA_UNATTENDED === '1' || env.NODE_TEST_CONTEXT || env.CI);

/** The command that shows file f selected where the system can (Finder: open -R; Explorer: /select), else its folder. */
export function fileManagerCommand(f: string, platform: NodeJS.Platform = process.platform): [string, string[]] {
  if (platform === 'darwin') return ['open', ['-R', f]];
  if (platform === 'win32') return ['explorer.exe', [`/select,"${f}"`]];
  return ['xdg-open', [path.dirname(f)]];
}

/** Shows f in the file manager unless the run is unattended. Whether a window was asked for; a missing file manager never fails it. */
export function showInFileManager(f: string, env: NodeJS.ProcessEnv = process.env): boolean {
  if (unattended(env)) return false;
  const [cmd, args] = fileManagerCommand(f);
  spawn(cmd, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: process.platform === 'win32' })
    .on('error', () => {})
    .unref();
  return true;
}
