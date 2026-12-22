// Runs TLC on a TLA+ module once per config and compares each result with what the config is expected to give.
// Exit 0 when every config gives its expected result, 1 when one differs, 2 when TLC could not run. TLA2TOOLS=<path to
// tla2tools.jar> uses that jar; otherwise TLC 1.7.4 is downloaded once to ~/.cache/moga-tla and its sha256 checked (the
// same pin as the pstack statechart skill). Needs java on PATH (or JAVA). Used by formal/*/check.mjs.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const URL_JAR = 'https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar';
const SHA = '936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88';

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

/** expect: each config's name and 'pass' or the invariant(s) it should break; more: another module's checks run after
 * (its own configs' results counted with these). */
export function check(here, module, expect, more = []) {
  let wrong = run(here, module, expect);
  for (const m of more) wrong += run(here, m.module, m.expect);
  process.exit(wrong ? 1 : 0);
}

/** Runs one module's configs: answers how many gave other than expected. */
function run(here, module, expect) {
  const tlc = jar();
  const java = process.env.JAVA ?? 'java';
  let wrong = 0;
  for (const [cfg, want] of Object.entries(expect)) {
    const meta = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-tlc-'));
    // a config that should break a rule runs on one worker: which broken rule TLC reports first then is the same every
    // run (with several, the workers' order picks one of the rules a config breaks, and CI saw the other one)
    const workers = want === 'pass' ? 'auto' : '1';
    const r = spawnSync(java, ['-cp', tlc, 'tlc2.TLC', '-config', `${cfg}.cfg`, '-workers', workers, '-metadir', meta, `${module}.tla`], {
      cwd: here,
      encoding: 'utf8',
    });
    fs.rmSync(meta, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    const out = `${r.stdout}${r.stderr}`;
    // a temporal property broken (a liveness one) reads "temporal violated"
    const broken =
      /(?:Invariant|Action property) (\w+) is violated/.exec(out)?.[1] ?? (out.includes('Temporal properties were violated') ? 'temporal' : undefined);
    const passed = out.includes('Model checking completed. No error has been found.');
    if (!broken && !passed) {
      console.error(`${cfg}: TLC did not finish\n${out}`);
      process.exit(2);
    }
    const got = broken ? `${broken} violated` : 'pass';
    const ok = want === 'pass' ? passed : !!broken && want.includes(broken);
    const states = [...out.matchAll(/([\d,]+) distinct states found/g)].at(-1)?.[1];
    console.log(`${ok ? 'ok  ' : 'DIFF'} ${cfg.padEnd(12)} ${got.padEnd(32)} expected: ${want} (${states} states)`);
    if (!ok) {
      wrong++;
      console.log(out.slice(out.indexOf('Error:'), out.indexOf('states generated')));
    }
  }
  return wrong;
}
