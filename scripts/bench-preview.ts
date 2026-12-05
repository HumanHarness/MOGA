// The preview on a large film (examples/sample's moga-promo): how soon the frame at the playhead shows when it opens,
// how long until the whole film is ready, how long a jump takes to a time not shown yet (cold) and to one shown before
// (warm), and how many frames a playback drops, on this machine and with the CPU slowed 4× (as an iPad's).
//   node scripts/bench-preview.ts [--slow N] [--at seconds] [--json out/bench/preview.json]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (k: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const EXAMPLE = arg('--example') ?? 'sample';
const COMPOSITION = arg('--composition') ?? 'moga-promo';
const AT = Number(arg('--at') ?? 40);
const SLOWS = arg('--slow') ? [Number(arg('--slow'))] : [1, 4];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-preview-'));
fs.cpSync(path.join(REPO, 'examples', EXAMPLE), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const ctx = createContext(dir);
const server = await listen(createStageHandler(ctx.project), 0);
const port = (server.address() as { port: number }).port;
const browser = await chromium.launch();

type Answer = [number, { type: string; seq?: number; t?: number }];
async function measure(slow: number) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  await page.addInitScript(() => {
    const w = window as any;
    w.answers = [];
    w.nsh = { postMessage: (s: string) => w.answers.push([performance.now(), JSON.parse(s)]) };
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
  await page.goto(`http://127.0.0.1:${port}/runtime/stage.html`);
  await page.waitForFunction(() => (window as any).answers.some((a: Answer) => a[1].type === 'hello'));
  const out: Record<string, number> = {};
  // open at the playhead: the time to the stage's answer (its frame at AT shown), then to everything ready
  const opened = await page.evaluate(
    async ([composition, at]) => {
      const w = window as any;
      const t0 = performance.now();
      postMessage(JSON.stringify({ type: 'frame', t: at }), '*');
      postMessage(JSON.stringify({ type: 'load', composition, seq: 1 }), '*');
      const wait = async (ok: () => unknown) => {
        for (;;) {
          const v = ok();
          if (v) return v;
          await new Promise((r) => setTimeout(r, 2));
        }
      };
      const loaded = (await wait(() => w.answers.find((a: Answer) => a[1].seq === 1 && a[1].type === 'loaded'))) as Answer;
      const first = loaded[0] - t0;
      // fully ready: a stage that loads in the background says so (window.MOGA.complete); else it is ready once loaded
      await wait(() => !w.MOGA.complete || w.MOGA.complete());
      const all = performance.now() - t0;
      return { first, all, t: w.MOGA.compiled ? 1 : 0 };
    },
    [COMPOSITION, AT] as const,
  );
  out.firstFrameMs = Math.round(opened.first);
  out.readyMs = Math.round(opened.all);
  // seeks: cold (a time far from what was shown), then warm (back to it); each paint until the browser draws it
  const seek = (t: number) =>
    page.evaluate(async (t) => {
      const w = window as any;
      const t0 = performance.now();
      await w.MOGA.scrub(t);
      if (w.MOGA.settled) await w.MOGA.settled();
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      return performance.now() - t0;
    }, t);
  const total = await page.evaluate(() => (window as any).TOTAL as number);
  const colds: number[] = [];
  const warms: number[] = [];
  for (const k of [0.05, 0.25, 0.55, 0.85]) colds.push(await seek(k * total));
  for (const k of [0.05, 0.25, 0.55, 0.85]) warms.push(await seek(k * total));
  const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]!;
  out.seekColdMs = Math.round(med(colds));
  out.seekColdMaxMs = Math.round(Math.max(...colds));
  out.seekWarmMs = Math.round(med(warms));
  // a drag across 10 s from AT, one position per animation frame
  const drag = await page.evaluate(async (at) => {
    const w = window as any;
    const ms: number[] = [];
    for (let i = 0; i < 120; i++) {
      const t0 = performance.now();
      w.MOGA.scrub(at + (i / 120) * 10);
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      ms.push(performance.now() - t0);
    }
    ms.sort((a, b) => a - b);
    return { p50: ms[60]!, p95: ms[114]! };
  }, AT);
  out.dragP50Ms = Math.round(drag.p50);
  out.dragP95Ms = Math.round(drag.p95);
  // playback: 5 s from AT on the stage's clock; frames it should show against frames it showed
  const played = await page.evaluate(async (at) => {
    const w = window as any;
    const fps = w.MOGA.compiled.meta.fps;
    let shown = 0;
    let first = 0;
    let lastAt = 0;
    const gaps: number[] = [];
    await new Promise<void>((done) => {
      w.MOGA.play(at, (t: number | null) => {
        const now = performance.now();
        if (t === null) return done();
        if (!first) first = now;
        else gaps.push(now - lastAt);
        lastAt = now;
        shown++;
        if (now - first > 5000) {
          w.MOGA.pause();
          done();
        }
      });
    });
    const secs = (lastAt - first) / 1000;
    gaps.sort((a, b) => a - b);
    return { shown, expected: Math.round(secs * fps), fps, p95gap: gaps[Math.floor(gaps.length * 0.95)] ?? 0 };
  }, AT);
  out.playShown = played.shown;
  out.playDropped = Math.max(0, played.expected - played.shown);
  out.playDroppedPct = +((100 * out.playDropped) / Math.max(1, played.expected)).toFixed(1);
  out.playP95GapMs = Math.round(played.p95gap);
  // an edit: the stage loading what it shows again
  const edit = await page.evaluate(async (composition) => {
    const w = window as any;
    const t0 = performance.now();
    postMessage(JSON.stringify({ type: 'load', composition, seq: 2 }), '*');
    for (;;) {
      const a = w.answers.find((a: Answer) => a[1].seq === 2 && a[1].type === 'loaded');
      if (a) return a[0] - t0;
      await new Promise((r) => setTimeout(r, 2));
    }
  }, COMPOSITION);
  out.editMs = Math.round(edit);
  await page.close();
  return out;
}

const report: Record<string, Record<string, number>> = {};
try {
  for (const slow of SLOWS) {
    report[`cpu×${slow}`] = await measure(slow);
    console.log(`cpu×${slow}`, JSON.stringify(report[`cpu×${slow}`]));
  }
} finally {
  await browser.close();
  server.close();
  await ctx.renderer.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
const json = arg('--json');
if (json) fs.writeFileSync(path.resolve(REPO, json), JSON.stringify(report, null, 2));
