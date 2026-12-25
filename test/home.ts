// Loaded with `node --import` before the tests: every test process (one per file) gets a temp folder of its own and an
// empty MOGA home inside it, and removes the folder when it ends.
// - MOGA home: no test reads or writes the person's ~/.moga (its projects list, usage, settings, Hub sign-in) or another
//   file's, whichever MOGA_HOME the shell had. A test file that sets MOGA_HOME itself still wins.
// - Temp folder: TMPDIR (on Windows TEMP and TMP, since Node ignores TMPDIR there) points into it, so every os.tmpdir()
//   of the test and of what it starts (the CLI, `moga serve`, Chrome) lands there: copies of examples/tobs, goldens,
//   renders. Tests left them behind, and parallel runs filled the disk (33 GB in an hour).
// Each folder sits right under the system temp folder, not nested in the test runner's: Chrome's socket path, under
// TMPDIR, must stay under 104 characters on a Mac.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.MOGA_TEST_TMPROOT ??= os.tmpdir();
fs.mkdirSync(process.env.MOGA_TEST_TMPROOT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(process.env.MOGA_TEST_TMPROOT, 'moga-t-'));
process.env.TMPDIR = tmp;
// Windows names it by these two, and os.tmpdir() reads no TMPDIR there
if (process.platform === 'win32') process.env.TEMP = process.env.TMP = tmp;
process.env.MOGA_HOME = fs.mkdtempSync(path.join(tmp, 'home-'));
// - Keys: a model service's key stays in the test's own providers.json, never in this computer's keychain (agent/secrets.ts).
process.env.MOGA_KEY_STORE ??= 'file';
// - What is still in JSON is drawn: the browser pipeline is off by default, and its tests stay until it goes (ops/chromium.ts).
process.env.MOGA_JSON_STAGE ??= '1';
// - File manager: reveal never opens Finder, Explorer or a folder window on the computer the tests run on (ops/reveal.ts).
process.env.MOGA_FILE_MANAGER ??= 'off';
// - Disk: a test keeps its frames on a nearly full disk too, whoever starts it (ops/disk-budget.ts freeFloor).
process.env.MOGA_DISK_FREE_MB ??= '1';

const clean = () => {
  // the serve a `moga mcp` of the test started goes on without it (ops/shared-serve.ts)
  try {
    const { pid } = JSON.parse(fs.readFileSync(path.join(process.env.MOGA_HOME!, 'serve', 'serve.json'), 'utf8')) as { pid: number };
    if (pid !== process.pid) process.kill(pid, 'SIGKILL');
  } catch {
    // none runs
  }
  try {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 });
  } catch (e) {
    if (process.platform !== 'win32') throw e;
    // Windows keeps a folder while a program has files open in it, and Playwright closes a Chrome left running only after
    // this handler: a process that outlives this one removes the folder, trying for a minute (rmSync's own maxRetries does
    // not wait on EPERM before Node 26).
    const rm = `let n = 0; const go = () => { try { fs.rmSync(process.argv[1], { recursive: true, force: true }); } catch { if (++n < 120) setTimeout(go, 500); } }; go();`;
    spawn(process.execPath, ['-e', rm, tmp], { cwd: os.homedir(), detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }
};
process.on('exit', clean);
// The runner stops a file that outlasts its timeout with SIGTERM; Ctrl-C sends SIGINT. Neither runs 'exit' on its own.
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    clean();
    process.kill(process.pid, signal);
  });
