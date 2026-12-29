// Model-checks formal/export/Export.tla and Resume.tla with TLC, once per config, and compares each result with what the config is
// expected to give (EXPECT below). Exit 0 when every config gives its expected result, 1 when one differs, 2 when TLC
// could not run. TLA2TOOLS=<path to tla2tools.jar> uses that jar; otherwise TLC 1.7.4 is downloaded once to
// ~/.cache/moga-tla and its sha256 checked (the same pin as formal/opfs/check.mjs). Needs java on PATH (or JAVA).
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = import.meta.dirname;
const URL_JAR = 'https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar';
const SHA = '936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88';

/** What each config gives on the code as it is (engine/src/encode/readback.rs Readback::push and pop, ops/run-beside.ts
 * pipeBeside, ops/sound-mix.ts encodeFilmSound; ops/export-run.ts, ops/engine-draw.ts engineVideoOf). */
const EXPECT = process.env.ONLY
  ? { [process.env.ONLY]: 'pass' }
  : {
      // the code: the oldest copy waited for and handed over; the film delivered once both programs ended well
      Export: 'pass',
      // the newest copy handed over first: frames out of order
      Newest: 'InOrder violated',
      // only ffmpeg's end looked at: a mixer that dies leaves a film with half of its sound, delivered
      OnlyFfmpeg: 'Whole violated',
      // the code: an export cut off and gone on with
      Resume: 'pass',
      // a part's note written before the part is on the disk: a power cut leaves an empty part in the film
      NoteFirst: 'Whole violated',
      // the parts removed before the film is on the disk: a power cut takes both
      RemoveFirst: 'Whole violated',
      // gone on with though its media changed: a film of two
      AnyMedia: 'Whole violated',
      // drawn with what the project says of its media now, not when the export began: a film of two
      LiveSettings: 'Whole violated',
      // a part made in the tab before storage has what the export began with: the tab ends, and it cannot go on (#3158)
      PartWithout: 'GoesOn violated',
    };
/** The module a config is of. */
const RESUME = ['Resume', 'NoteFirst', 'RemoveFirst', 'AnyMedia', 'LiveSettings', 'PartWithout'];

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
  const r = spawnSync(
    java,
    ['-cp', tlc, 'tlc2.TLC', '-config', `${cfg}.cfg`, '-workers', 'auto', '-metadir', meta, RESUME.includes(cfg) ? 'Resume.tla' : 'Export.tla'],
    {
      cwd: here,
      encoding: 'utf8',
    },
  );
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
