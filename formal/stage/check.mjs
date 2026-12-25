// PlayReports and PreviewPlayback follow studio/features/preview-stage.ts and studio/features/feedback.ts
// through studio/features/stage-view.tsx and studio/features/native-stage.tsx to studio/ext/moga-native/src/stage.rs.
// The web path crosses runtime/host.ts, runtime/engine-stage.ts, runtime/engine-serve.ts,
// runtime/engine-client.ts and runtime/engine-worker.ts.
// Model-checks the stage lifecycle with TLC, once per config, and compares each result with what the config is
// expected to give (EXPECT below). Exit 0 when every config gives its expected result, 1 when one differs, 2 when TLC
// could not run. TLA2TOOLS=<path to tla2tools.jar> uses that jar; otherwise TLC 1.7.4 is downloaded once to
// ~/.cache/moga-tla and its sha256 checked (the same pin as formal/opfs/check.mjs). Needs java on PATH (or JAVA).
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const URL_JAR = 'https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar';
const SHA = '936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88';

/** What each config gives on the code as it is at the sync commit (see .agents/skills/verify-stage-hello). A temporal
 * violation (EventuallyReady or CoversDrawn) reads "temporal violated". */
const EXPECT = {
  // the code: the watchdog starts again any page that owes an answer and stays silent, every time, with a wait that
  // grows past any page that does start and a count reset only once the page draws; covers wait while the preview loads
  StageHello: 'pass',
  // the code before #574 (44486bd): two restarts then none, and covers start while the preview loads
  Before: 'CoverWaits violated',
  // #574 as first pushed: the timer armed only by the HTML fetch (spent on the start screen), a 30 s ceiling
  PR574: 'temporal violated',
  // #574's second push (c3bdc25): a timer per page and a growing wait, but only for the hello: a page that stops
  // after its hello is never started again
  Timers: 'temporal violated',
  // each rule of the watchdog taken out alone: the check can fail on each
  NoGrow: 'temporal violated',
  ResetAtHello: 'temporal violated',
  NoHold: 'CoverWaits violated',
  // a web view that goes left st().web set: the covers wait on a page that is gone, for good
  NoRelease: 'temporal violated',
  // a desktop's stage, drawn in the Studio's own process: never started again, and drawn in the end
  NativeStage: 'pass',
  // the same stage watched as a page is (before #2770): one that is only slow is started again
  NativeWatched: 'NeverCut violated',
};

// StageContent starts after initial paint. StageHello's outer ready flag does
// not establish what pixels or sandboxes the inner stage currently owns.
const CONTENT_EXPECT = {
  StageContent: 'pass',
  StaleContent: 'NewestPaintOnly violated',
  RemountContent: 'KeepsCompatibleFrame violated',
  LeakContent: 'RetiredResourcesReleased violated',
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
const cases = [
  { model: 'ForwardPicture', cfg: 'ForwardPicture', want: 'pass' },
  { model: 'ForwardPicture', cfg: 'CardRollback', want: 'Forward violated' },
  { model: 'ForwardPicture', cfg: 'HeldSeek', want: 'Fresh violated' },
  { model: 'PauseHold', cfg: 'PauseHold', want: 'pass' },
  { model: 'PauseHold', cfg: 'PauseByStudio', want: 'NoStepBack violated' },
  { model: 'PauseHold', cfg: 'PauseUntold', want: 'Agree violated' },
  { model: 'PlayReports', cfg: 'PlayReports', want: 'pass' },
  { model: 'PlayReports', cfg: 'LateTime', want: 'NoRollback violated' },
  { model: 'PlayReports', cfg: 'LateEnd', want: 'NoFalseEnd violated' },
  { model: 'PreviewPlayback', cfg: 'PreviewPlayback', want: 'pass' },
  ...['SampledResume', 'EqualSeek'].map((cfg) => ({ model: 'PreviewPlayback', cfg, want: 'HoldsFrame violated' })),
  ...['ReleasedPort', 'InactiveReport', 'OldLoaded'].map((cfg) => ({ model: 'PreviewPlayback', cfg, want: 'IgnoresLate violated' })),
  { model: 'PausedSeek', cfg: 'PausedSeek', want: 'pass' },
  { model: 'PausedSeek', cfg: 'LostSeek', want: 'SettledFrameReady violated' },
  { model: 'StageSound', cfg: 'StageSound', want: 'pass' },
  { model: 'StageSound', cfg: 'LateSound', want: 'OnlyCurrentPlay violated' },
  { model: 'PreviewReload', cfg: 'PreviewReload', want: 'pass' },
  { model: 'PreviewReload', cfg: 'ReloadOnTab', want: 'OnlyContentReloads violated' },
  { model: 'PreviewReload', cfg: 'ReloadOnLayout', want: 'OnlyContentReloads violated' },
  { model: 'PreviewReload', cfg: 'ReloadStaleReply', want: 'CurrentReplyOnly violated' },
  { model: 'PreviewReload', cfg: 'ReloadOldTier', want: 'LatestTierWins violated' },
  ...Object.entries(EXPECT).map(([cfg, want]) => ({ model: 'StageHello', cfg, want })),
  ...Object.entries(CONTENT_EXPECT).map(([cfg, want]) => ({ model: 'StageContent', cfg, want })),
  { model: 'StageHtml', cfg: 'StageHtml', want: 'pass' },
  { model: 'StageHtml', cfg: 'WrongMount', want: 'RightAddress violated' },
  { model: 'StageHtml', cfg: 'LateHtml', want: 'LatestAnswer violated' },
  { model: 'StageHtml', cfg: 'RetryHtml', want: 'LatestAnswer violated' },
  // the web view ends on the page of the kind shown (the engine's for a TSX tab, the DOM stage's otherwise)
  { model: 'StagePageKind', cfg: 'StagePageKind', want: 'pass' },
  // an answer for a kind no longer shown taken: the DOM stage's HTML landing last is kept, for good
  { model: 'StagePageKind', cfg: 'StaleKind', want: 'temporal violated' },
];
for (const { model, cfg, want } of cases) {
  const meta = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-tlc-'));
  const r = spawnSync(java, ['-cp', tlc, 'tlc2.TLC', '-config', `${cfg}.cfg`, '-workers', 'auto', '-metadir', meta, `${model}.tla`], {
    cwd: here,
    encoding: 'utf8',
  });
  fs.rmSync(meta, { recursive: true, force: true, maxRetries: 5 });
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
  console.log(`${ok ? 'ok  ' : 'DIFF'} ${cfg.padEnd(15)} ${got.padEnd(32)} expected: ${want} (${states} states)`);
  if (!ok) {
    wrong++;
    console.log(out.slice(out.indexOf('Error:'), out.indexOf('states generated')));
  }
}
process.exit(wrong ? 1 : 0);
