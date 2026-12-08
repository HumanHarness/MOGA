// Run the analytics recursion model and its negative controls with the same TLC release as formal/stage.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const pin = '936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88';
const jar = path.resolve(process.env.TLA2TOOLS || path.join(os.homedir(), '.cache', 'moga-tla', 'tla2tools-1.7.4.jar'));
if (!fs.existsSync(jar) || createHash('sha256').update(fs.readFileSync(jar)).digest('hex') !== pin) {
  console.error('Set TLA2TOOLS to the pinned tla2tools 1.7.4 jar (see README.md), or run formal/stage/check.mjs to cache it.');
  process.exit(2);
}
const expected = {
  ReportGuard: 'pass',
  ReportRecursive: 'NoSelfReporting',
  ReportOptOut: 'pass',
  ReportDropsLocalLog: 'EveryFailureIsRetained',
};
let failures = 0;
for (const [name, want] of Object.entries(expected)) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-report-loop-'));
  try {
    const r = spawnSync(
      process.env.JAVA || 'java',
      ['-cp', jar, 'tlc2.TLC', '-config', name + '.cfg', '-workers', '1', '-metadir', scratch, 'ReportLoop.tla'],
      { cwd: import.meta.dirname, encoding: 'utf8' },
    );
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
    const got = /Invariant (\w+) is violated/.exec(out)?.[1] ?? (out.includes('Model checking completed. No error has been found.') ? 'pass' : 'other failure');
    const matched = got === want;
    console.log(`${matched ? 'ok' : 'DIFF'} ${name}: ${got} (expected ${want})`);
    if (!matched) {
      console.error(r.error ?? out);
      failures++;
    }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}
process.exitCode = failures ? 1 : 0;
