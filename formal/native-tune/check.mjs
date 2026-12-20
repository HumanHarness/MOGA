// Model-checks formal/native-tune/NativeTune.tla with TLC, once per config, and compares each result with what the config is
// expected to give (EXPECT below). Exit 0 when every config gives its expected result, 1 when one differs, 2 when TLC
// could not run. TLA2TOOLS=<path to tla2tools.jar> uses that jar; otherwise TLC 1.7.4 is downloaded once to
// ~/.cache/moga-tla and its sha256 checked (the same pin as formal/opfs/check.mjs). Needs java on PATH (or JAVA).
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const URL_JAR = 'https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar';
const SHA = '936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88';

/** What each config gives on the code as it is (studio/ext/moga-native/src/stage.rs: tune_here, load_tunes, the
 * load drawn; studio/features/preview-stage.ts: untuneNow, tuneForLoad). A temporal violation (Settles) reads "temporal
 * violated". */
const EXPECT = process.env.ONLY
  ? { [process.env.ONLY]: 'pass' }
  : {
      // the code: a load drawn sets in it again only a tune taken since it was asked
      NativeTune: 'pass',
      // before the fix: every load drawn set the tune held in place again, also one the Studio had let go: after a drag,
      // an undo or a new keyframe never showed
      Keep: 'DrawsLoad violated',
      // a tune let go (Escape) while a load carrying it was compiled: the load draws it, and nothing takes it off
      NoRetune: 'temporal violated',
    };

function jar() {
  if (process.env.TLA2TOOLS) return process.env.TLA2TOOLS;
  const dir = path.join(os.homedir(), '.cache', 'moga-tla');
  const f = path.join(dir, 'tla2tools-1.7.4.jar');
  if (!fs.existsSync(f)) {
    fs.mkdirSync(dir, { recursive: true });
    execFileSync('curl', ['-sSL', '-o', f, URL_JAR], { stdio: 'inherit' });
  }
  const got = createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  if (got !== SHA) {
    fs.rmSync(f);
    console.error(`tla2tools.jar checksum ${got} is not ${SHA}; removed it`);
    process.exit(2);
  }
  return f;
}

const tlc = jar();
const java = process.env.JAVA ?? 'java';
let wrong = 0;
for (const [cfg, want] of Object.entries(EXPECT)) {
  const meta = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-tlc-'));
  const r = spawnSync(java, ['-cp', tlc, 'tlc2.TLC', '-config', `${cfg}.cfg`, '-workers', 'auto', '-metadir', meta, 'NativeTune.tla'], {
    cwd: here,
    encoding: 'utf8',
  });
  fs.rmSync(meta, { recursive: true, force: true });
  const out = `${r.stdout}${r.stderr}`;
  const broken = /Invariant (\w+) is violated/.exec(out)?.[1] ?? (out.includes('Temporal properties were violated') ? 'temporal' : undefined);
  const passed = out.includes('Model checking completed. No error has been found.');
  if (!broken && !passed) {
    console.error(`${cfg}: TLC did not finish\n${out}`);
    process.exit(2);
  }
  const got = broken ? `${broken} violated` : 'pass';
  const ok = want === 'pass' ? passed : !!broken && want.includes(broken);
  const states = /([\d,]+) distinct states found/.exec(out)?.[1];
  console.log(`${ok ? 'ok  ' : 'DIFF'} ${cfg.padEnd(12)} ${got.padEnd(32)} expected: ${want} (${states} states)`);
  if (!ok) {
    wrong++;
    console.log(out.slice(out.indexOf('Error:'), out.indexOf('states generated')));
  }
}
process.exit(wrong ? 1 : 0);
