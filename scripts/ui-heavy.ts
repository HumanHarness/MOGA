// The Studio under a heavy project: an M3 Expressive motion poster of about 1,350 animated m3e-shape elements (the
// size of the Hub's @moga/motion-poster), generated from a test picture by scripts/m3e-poster.ts, then opened, drawn
// and played in a real browser and held to the ceilings in bench/ui-perf.json (`heavy.<browser>`). It is the case where
// a cost per element per frame (a component rebuilding its DOM, a list searched once per element) turns into a preview
// that cannot play, which the sample project's few dozen elements never show.
//   open    the poster opened: time until its preview is ready, and the memory it rests at
//   frame   ten frames across the poster drawn on the stage one at a time: the middle and the worst, and how many
//           elements the stage holds
//   play    the poster played for 6 s: frames the Studio drew a second, frames the stage painted a second (stageFps),
//           the worst frame, memory after
// Times past their ceilings fail only on CI or a hardware GPU (scripts/ui-perf/machine.ts); counts fail anywhere.
// Needs ffmpeg (the picture and the poster script) and a web build.
//   pnpm web:build && node scripts/ui-heavy.ts [--browser chromium|ipad] [--keep <dir>]
// --keep leaves the project there. The web version runs only the components built with it (web/vite.config.ts, by
// their content), so a shape that drew nothing fails the run: a poster of empty elements is fast and proves nothing.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { judge, machine, type Machine } from './ui-perf/machine.ts';
import { REPO, UI_PERF, frameGaps, launch, openStudio, serve, type Engine } from './ui-perf/studio.ts';

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1]! : d;
};
const engine = arg('--browser', 'chromium') as Engine;
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim();
type Limit = { max?: number; min?: number };
const limits = ((UI_PERF as { heavy?: Record<string, Record<string, Record<string, Limit>>> }).heavy ?? {})[engine] ?? {};

// ---- the project: the sample's components and tokens, no compositions of its own, and the poster
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-heavy-'));
const dir = path.resolve(arg('--keep', path.join(tmp, 'poster')));
fs.rmSync(dir, { recursive: true, force: true });
fs.cpSync(path.join(REPO, 'examples/sample'), dir, { recursive: true });
for (const f of fs.readdirSync(path.join(dir, 'compositions'))) fs.rmSync(path.join(dir, 'compositions', f), { recursive: true });
fs.rmSync(path.join(dir, 'media'), { recursive: true, force: true });
fs.mkdirSync(path.join(dir, 'media'));
fs.mkdirSync(path.join(dir, 'ref'), { recursive: true });
// a test card: flat fields and fine edges, so the mosaic cuts it into a poster's mix of big and small shapes
execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1080x1350:d=1', '-frames:v', '1', '-y', path.join(dir, 'ref/card.png')]);
fs.writeFileSync(path.join(dir, 'poster.json'), JSON.stringify({ image: 'ref/card.png', composition: 'poster', duration: 10, colors: 12, density: 2 }));
const made = execFileSync(process.execPath, [path.join(REPO, 'scripts/m3e-poster.ts'), dir], { encoding: 'utf8' });
const shapes = Number(/(\d+) shapes/.exec(made)?.[1] ?? 0);
console.log(`ui-heavy: ${engine}, a poster of ${shapes} shapes, checkout ${revision}`);

const results: Record<string, Record<string, number>> = {};
const failed: string[] = [];
/** times past their ceilings on a machine they are not held to (scripts/ui-perf/machine.ts) */
const slow: string[] = [];
let host: Machine | undefined;
type FrameSample = { frame: number; drawMs: number; nextFrameMs: number; totalMs: number };
let frameSamples: FrameSample[] = [];
const report = (scenario: string, m: Record<string, number>) => {
  results[scenario] = m;
  for (const [k, v] of Object.entries(m)) {
    const l = limits[scenario]?.[k];
    let mark = '';
    if (l) {
      const { verdict, bound } = judge(k, v, l, host);
      mark = `${verdict === 'ok' ? 'ok' : verdict.toUpperCase()} (${bound})`;
      if (verdict !== 'ok') (verdict === 'fail' ? failed : slow).push(`${scenario}.${k} = ${v} (${bound})`);
    }
    console.log(`  ${scenario.padEnd(6)} ${k.padEnd(16)} ${String(v).padStart(8)}  ${mark}`);
  }
};

const { base, server } = await serve(path.resolve(REPO, arg('--dist', 'web/dist')));
const browser = await launch(engine);
try {
  host = await machine(browser);
  const t0 = Date.now();
  const s = await openStudio(browser, base, { engine, project: dir, composition: 'poster' });
  const page = s.page;
  const openMs = Date.now() - t0;
  // Opening leaves 90 to 480 MB that Chromium gives back at once, some 13 s later: read before that, the same build was
  // anywhere from 1,150 to 1,540 MB. The lowest reading over 20 s is what the open poster keeps, the same each time
  let rests = Infinity;
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(1000);
    rests = Math.min(rests, (await s.sample()).rssMB ?? 0);
  }
  report('open', { shapes, ms: openMs, rssMB: rests });

  const stage = s.stage();
  if (!stage) throw new Error('no stage');
  const drawn = await stage.evaluate(async () => {
    const w = window as unknown as { renderFrameIndex: (n: number) => Promise<unknown> };
    const samples: FrameSample[] = [];
    // the engine's page draws the poster into its canvas and names the elements each frame drew: a shape counts once
    // any of the frames drew it, as the stage's elements count once they hold a path
    const engine = (window as unknown as { MOGA: { drawn?: () => Promise<string[]> } }).MOGA.drawn;
    const seen = new Set<string>();
    for (const n of [0, 30, 60, 90, 120, 150, 180, 210, 240, 270]) {
      const t = performance.now();
      await w.renderFrameIndex(n);
      const drawn = performance.now();
      await new Promise(requestAnimationFrame);
      const end = performance.now();
      samples.push({ frame: n, drawMs: drawn - t, nextFrameMs: end - drawn, totalMs: end - t });
      if (engine) for (const id of await engine()) seen.add(id);
    }
    return {
      samples,
      nodes: document.getElementsByTagName('*').length,
      drawn: engine ? seen.size : [...document.querySelectorAll('m3e-shape')].filter((e) => e.querySelector('path')).length,
    };
  });
  frameSamples = drawn.samples;
  const sorted = frameSamples.slice().sort((a, b) => a.totalMs - b.totalMs);
  const worst = sorted.at(-1)!;
  console.log(`  worst  frame ${worst.frame}: draw ${Math.round(worst.drawMs)} ms, next animation frame ${Math.round(worst.nextFrameMs)} ms`);
  if (drawn.drawn < shapes) failed.push(`only ${drawn.drawn} of ${shapes} shapes drew (a component that did not load?)`);
  report('frame', { middleMs: Math.round(sorted[sorted.length >> 1]!.totalMs), worstMs: Math.round(worst.totalMs), nodes: drawn.nodes, drawn: drawn.drawn });

  const gaps = await frameGaps(page);
  // the frames the stage itself painted while playing (runtime/engine-stage.ts tally, window.MOGA.tally)
  const stageFrames = () => stage.evaluate(() => (window as unknown as { MOGA: { tally: { frames: number } } }).MOGA.tally.frames);
  const f0 = await stageFrames();
  const m = await gaps.mark();
  const pt = Date.now();
  await page.locator('[data-testid="play"]').first().click();
  await page.waitForTimeout(6000);
  const g = await gaps.since(m);
  const playMs = Date.now() - pt;
  const stageTimes = (await stageFrames()) - f0;
  await page.locator('[data-testid="play"]').first().click();
  report('play', {
    framesPerSecond: Math.round(g.length / (playMs / 1000)),
    stageFps: +(stageTimes / (playMs / 1000)).toFixed(1),
    worstFrameMs: Math.round(Math.max(0, ...g)),
    rssMB: (await s.sample()).rssMB ?? 0,
  });
  if (s.errors.length) failed.push(`page errors: ${s.errors.join(' | ')}`);
  if (s.crashed()) failed.push('the tab crashed');
  await s.close();
} finally {
  await browser.close();
  server.close();
  if (!process.argv.includes('--keep')) fs.rmSync(tmp, { recursive: true, force: true });
}
const out = path.join(REPO, 'out/ui-heavy', `${engine}.json`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ revision, engine, machine: host, shapes, results, frameSamples, failed, slow }, null, 2));
if (slow.length) console.log(`\nSLOW (not failed: ${host?.why}):\n  ${slow.join('\n  ')}`);
console.log(failed.length ? `\nFAIL:\n  ${failed.join('\n  ')}` : '\nok: within bench/ui-perf.json heavy');
console.log(`numbers: ${path.relative(REPO, out)}`);
process.exit(failed.length ? 1 : 0);
