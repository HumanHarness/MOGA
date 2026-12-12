// Joins the raw files of this folder into summary.json: per run and second, the live frame time and its class, profile's
// and the bake helper's times beside it, whether 3 trial frames predict the class, and the disk of baking only the
// heavy seconds against baking all of them.
//   node bench/live-or-bake/report.mjs   (reads live-*.json, headless-*.json; writes summary.json)
import fs from 'node:fs';
import path from 'node:path';
import { RUNS, runName, classify, quantile, round } from './projects.mjs';

const here = import.meta.dirname;
const read = (f) => JSON.parse(fs.readFileSync(path.join(here, f), 'utf8'));
const live = fs
  .readdirSync(here)
  .filter((f) => /^live-\d+\.json$/.test(f))
  .flatMap((f) => read(f).report);
const headless = fs
  .readdirSync(here)
  .filter((f) => /^headless-.*\.json$/.test(f))
  .map(read);
const CLASSES = ['light', 'edge', 'heavy'];
const median = (xs) => quantile(xs, 0.5);
const MiB = (b) => round(b / 2 ** 20, 1);

/** A frame's time: the main thread's work for it (done) or, when it held the thread past the next display frame, that
 * wait less one display frame (next − refresh), whichever is longer. */
const frameMs = (row, refresh) => Math.max(row[1], row[3] - refresh);

const runs = [];
for (const r of RUNS) {
  const l = live.find((x) => x.scenario === r.scenario && x.scale === r.scale);
  const h = headless.find((x) => x.scenario === r.scenario && x.scale === r.scale);
  if (!l) continue;
  const { fps, frames } = l;
  const budget = 1000 / fps;
  const seconds = Math.ceil(frames / fps);
  const prof = h?.profile ?? [];
  const per = [];
  for (let s = 0; s < seconds; s++) {
    const inSecond = (row) => Math.floor(row[0] / fps) === s;
    const expected = Math.min(fps, frames - s * fps);
    const passes = l.passes.map((p) => p.frames.filter(inSecond));
    const ms = passes.flat().map((row) => frameMs(row, l.refreshMs));
    const p95 = quantile(ms, 0.95);
    const cls = classify(p95, fps);
    const byPass = passes.map((rows) =>
      classify(
        quantile(
          rows.map((row) => frameMs(row, l.refreshMs)),
          0.95,
        ),
        fps,
      ),
    );
    const hs = h?.seconds.find((x) => x.s === s);
    const p = prof.find((x) => x.s === s);
    per.push({
      s,
      live: {
        p50: round(median(ms)),
        p95: round(p95),
        max: round(Math.max(...ms)),
        workP95: round(
          quantile(
            passes.flat().map((row) => row[1]),
            0.95,
          ),
        ),
        drawn: round(passes.reduce((n, rows) => n + rows.length, 0) / passes.length, 1),
        expected,
        lateVideo: passes.flat().filter((row) => row[4] > 0).length,
        class: cls,
        passesAgree: byPass.every((c) => c === byPass[0]),
      },
      profile: p ? { median: p.screenMs.median, p95: p.screenMs.p95, ratioP95: round(p.screenMs.p95 / p95), top: p.top } : null,
      capture: hs ? { ...hs.capture, ratioP95: round(hs.capture.p95 / p95) } : null,
      trialMs: hs?.trialMs,
      warmTrialMs: hs?.warmTrialMs,
      bakedBytes: hs?.bakedBytes ?? null,
    });
  }
  runs.push({
    run: runName(r),
    scenario: r.scenario,
    scale: r.scale,
    fps,
    budgetMs: round(budget),
    window: l.window,
    refreshMs: l.refreshMs,
    seconds: per,
    bake: h?.bake,
  });
}

// ---- the trial's prediction: 3 frames, the rule "all three ≤ 0.6 B → light, the slowest > B → heavy", first with the
// thresholds as they are, then scaled by how much slower the helper paints than the live stage (median ratio of all
// seconds)
const allSeconds = runs.flatMap((r) => r.seconds.map((s) => ({ ...s, run: r.run, fps: r.fps })));
const helperRatio = median(allSeconds.filter((s) => s.capture).map((s) => s.capture.ratioP95));
function trialClass(ms, fps, k = 1) {
  const b = (1000 / fps) * k;
  const slowest = Math.max(...ms);
  return slowest <= 0.6 * b ? 'light' : slowest <= b ? 'edge' : 'heavy';
}
function confusion(pick) {
  const m = Object.fromEntries(CLASSES.map((a) => [a, Object.fromEntries(CLASSES.map((b) => [b, 0]))]));
  let right = 0,
    n = 0;
  for (const s of allSeconds) {
    if (!s.trialMs) continue;
    const got = pick(s);
    m[s.live.class][got]++;
    n++;
    if (got === s.live.class) right++;
  }
  return { agree: round(right / n, 3), seconds: n, liveByTrial: m, missedHeavy: m.heavy.light + m.heavy.edge };
}
const trial = {
  helperOverLiveP95: round(helperRatio),
  raw: confusion((s) => trialClass(s.trialMs, s.fps)),
  scaled: confusion((s) => trialClass(s.trialMs, s.fps, helperRatio)),
  scaledWarm: confusion((s) => trialClass(s.warmTrialMs, s.fps, helperRatio)),
  // the trial's middle and last frame only (the first also carries the request and the page's first paint)
  scaledLastTwo: confusion((s) => trialClass(s.trialMs.slice(1), s.fps, helperRatio)),
};

// ---- disk: the whole film baked (today) against the heavy seconds only, and heavy plus a 1-second light gap between
// two heavy stretches (the doc's "按镜头合并"), and heavy plus edge
const disk = runs.map((r) => {
  const sum = (keep) => r.seconds.reduce((n, s, i) => n + (keep(s, i) ? (s.bakedBytes ?? 0) : 0), 0);
  const heavy = (i) => r.seconds[i]?.live.class === 'heavy';
  return {
    run: r.run,
    allMiB: MiB(sum(() => true)),
    heavyMiB: MiB(sum((s) => s.live.class === 'heavy')),
    heavyMergedMiB: MiB(sum((s, i) => s.live.class === 'heavy' || (heavy(i - 1) && heavy(i + 1)))),
    heavyEdgeMiB: MiB(sum((s) => s.live.class !== 'light')),
  };
});

const classes = runs.map((r) => ({
  run: r.run,
  seconds: r.seconds.length,
  ...Object.fromEntries(CLASSES.map((c) => [c, r.seconds.filter((s) => s.live.class === c).length])),
  livePassesAgree: r.seconds.filter((s) => s.live.passesAgree).length,
  liveP95: { median: round(median(r.seconds.map((s) => s.live.p95))), max: round(Math.max(...r.seconds.map((s) => s.live.p95))) },
  profileOverLive: r.seconds[0].profile
    ? {
        median: round(median(r.seconds.map((s) => s.profile.ratioP95))),
        min: round(Math.min(...r.seconds.map((s) => s.profile.ratioP95))),
        max: round(Math.max(...r.seconds.map((s) => s.profile.ratioP95))),
        profileSlowSeconds: r.seconds.filter((s) => s.profile.p95 > 1000 / r.fps).length,
      }
    : null,
  helperOverLive: r.seconds[0].capture
    ? {
        median: round(median(r.seconds.map((s) => s.capture.ratioP95))),
        min: round(Math.min(...r.seconds.map((s) => s.capture.ratioP95))),
        max: round(Math.max(...r.seconds.map((s) => s.capture.ratioP95))),
      }
    : null,
}));
const summary = { classes, disk, trial, runs };
fs.writeFileSync(path.join(here, 'summary.json'), JSON.stringify(summary, null, 1) + '\n');
console.log(JSON.stringify({ classes, disk, trial }, null, 1));
