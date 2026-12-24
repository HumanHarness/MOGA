// Model-checks formal/timeline-held/TimelineHeld.tla with TLC, once per config, and compares each result with what the config is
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

/** What each config gives on the code as it is (studio/features/held-timing.ts over held-value.ts's holder,
 * ops/registry/timeline-edit.ts checkBase, preview-stage.ts untune). A temporal violation (TableOnly or Settles) reads
 * "temporal violated". */
const EXPECT = process.env.ONLY
  ? { [process.env.ONLY]: 'pass' }
  : {
      // the code: one write with base as the hand lets go, refused when what it read changed since, the stage kept
      // until this copy has the write, a refused hold dropped
      TimelineHeld: 'pass',
      // rows read again while held end the hold, its view drawn anew: the move is lost (#2457)
      DropOnRead: 'NoLostHold violated',
      MoveContent: 'pass',
      ClockOnly: 'KeepReplacement violated',
      // no base check: a write replaces what another device or an agent set meanwhile
      NoBase: 'NoSilentOverwrite violated',
      // the held value let go as the answer comes back, before this copy has the write: the old times flash
      NoWait: 'NoFlashBack violated',
      // a refused write keeps the held value on screen: it never settles back to the document
      KeepOnRefuse: 'temporal violated',
      // a clip let go, drawn over the rows until they have it: once, with its keyframes, whatever is read or held meanwhile
      MoveHandover: 'pass',
      // ended by any change in the rows: another's edit elsewhere takes the clip back to where it was
      EndOnChange: 'Once violated',
      // ended only after the answer: rows read before it have the move, which is drawn twice
      EndOnAnswer: 'Once violated',
      // a refusal ends only what was not taken again since: put back, the clip stays drawn where the write was refused
      KeepRefused: 'Once violated',
      // a clip given up goes on from the rows as they are now: they may have the move, which is drawn twice
      FromAgain: 'Once violated',
      // keyframes follow once their values are read
      KeysAfter: 'KeysTogether violated',
      // a move told by its end going as far: with no duration written the end stays, and the move is taken for a trim
      MoveAsTrim: 'KeysTogether violated',
      // another clip the move changes, shown before its values are read: moved and cut, it is taken for a trimmed one
      OtherByEnd: 'OtherTogether violated',
      // moved as far as its start: also trimmed at its head, its keyframes went less far
      OtherByStart: 'OtherTogether violated',
      // rows read before the answer have the move too
      WaitForAnswer: 'OtherTogether violated',
      // the wait over without the values, the other clip's keyframes stay on, taken for a trimmed one's
      LateKept: 'OtherTogether violated',
      // only the open rows' values are read: a curve of a clip no longer picked loses its keyframes for good
      RowsOnly: 'temporal violated',
      // a value set on a clip the move changes, from the keyframes shown before it landed: at the wrong time (#2434)
      TypeShown: 'TypedRight violated',
      TypeAlone: 'LastKept violated',
    };

const HANDOVER = [
  'MoveHandover',
  'EndOnChange',
  'EndOnAnswer',
  'KeepRefused',
  'FromAgain',
  'KeysAfter',
  'MoveAsTrim',
  'OtherByEnd',
  'OtherByStart',
  'WaitForAnswer',
  'LateKept',
  'RowsOnly',
  'TypeShown',
  'TypeAlone',
];
/** The model of a config, where it is not TimelineHeld. */
const MODEL = {
  MoveContent: 'MoveContent.tla',
  ClockOnly: 'MoveContent.tla',
  ...Object.fromEntries(HANDOVER.map((c) => [c, 'MoveHandover.tla'])),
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
  const model = MODEL[cfg] ?? 'TimelineHeld.tla';
  const r = spawnSync(java, ['-cp', tlc, 'tlc2.TLC', '-config', `${cfg}.cfg`, '-workers', 'auto', '-metadir', meta, model], {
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
  // the last count: a slow run says how far it is on the way
  const states = [...out.matchAll(/([\d,]+) distinct states found/g)].at(-1)?.[1];
  console.log(`${ok ? 'ok  ' : 'DIFF'} ${cfg.padEnd(13)} ${got.padEnd(32)} expected: ${want} (${states} states)`);
  if (!ok) {
    wrong++;
    console.log(out.slice(out.indexOf('Error:'), out.indexOf('states generated')));
  }
}
process.exit(wrong ? 1 : 0);
