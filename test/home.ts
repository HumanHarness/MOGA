// Loaded with `node --import` before the tests: every test process (one per file) gets a temp folder of its own and an
// empty MOGA home inside it, and removes the folder when it ends.
// - MOGA home: no test reads or writes the person's ~/.moga (its projects list, usage, settings, Hub sign-in) or another
//   file's, whichever MOGA_HOME the shell had. A test file that sets MOGA_HOME itself still wins.
// - Temp folder: TMPDIR points into it, so every os.tmpdir() of the test and of what it starts (the CLI, `moga serve`,
//   Chrome) lands there: copies of examples/tobs, goldens, renders. Tests left them behind, and parallel runs filled the
//   disk (33 GB in an hour).
// Each folder sits right under the system temp folder, not nested in the test runner's: Chrome's socket path, under
// TMPDIR, must stay under 104 characters on a Mac.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MOGA_TEST_TMPROOT ??= os.tmpdir();
const tmp = fs.mkdtempSync(path.join(process.env.MOGA_TEST_TMPROOT, 'moga-t-'));
process.env.TMPDIR = tmp;
// Windows names it by these two, and os.tmpdir() reads no TMPDIR there
if (process.platform === 'win32') process.env.TEMP = process.env.TMP = tmp;
process.env.MOGA_HOME = fs.mkdtempSync(path.join(tmp, 'home-'));
// - Keys: a model service's key stays in the test's own providers.json, never in this computer's keychain (agent/secrets.ts).
process.env.MOGA_KEY_STORE ??= 'file';
// - File manager: reveal never opens Finder, Explorer or a folder window on the computer the tests run on (ops/reveal.ts).
process.env.MOGA_FILE_MANAGER ??= 'off';

const clean = () => {
  try {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  } catch (e) {
    // Windows removes no file a program still holds, and a Chrome told to end can hold its own for half a minute
    // (ops/chromium.ts letGo). That is no failure of the tests: a process that outlives this one tries again for a while.
    if (process.platform !== 'win32') throw e;
    const again = `require('node:fs').rmSync(process.argv[1], { recursive: true, force: true, maxRetries: 40, retryDelay: 100 })`;
    spawn(process.execPath, ['-e', again, tmp], {
      cwd: path.dirname(tmp),
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }).unref();
  }
};
process.on('exit', clean);
// The runner stops a file that outlasts its timeout with SIGTERM; Ctrl-C sends SIGINT. Neither runs 'exit' on its own.
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    clean();
    process.kill(process.pid, signal);
  });
