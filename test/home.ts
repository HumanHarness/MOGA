// Loaded with `node --import` before the tests: every test process (one per file) gets a MOGA home of its own, empty,
// so no test reads or writes the person's ~/.moga (its projects list, usage, settings, Hub sign-in) or another file's,
// whichever MOGA_HOME the shell had. A test file that sets MOGA_HOME itself still wins, and what a test starts (the CLI,
// `moga serve`) inherits it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-test-home-'));
process.env.MOGA_HOME = home;
process.on('exit', () => fs.rmSync(home, { recursive: true, force: true }));
