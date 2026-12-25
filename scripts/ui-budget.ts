// The Studio's performance budget: a few fixed scenarios a person does every day, measured in a real browser on the
// web version and held to the ceilings in bench/ui-perf.json (`scenarios.<browser>`), so a change that makes one of them
// slower or heavier turns the PR red (CI's ui-perf job) instead of reaching an iPad.
//   open           the sample project opened: time until its preview is ready, memory after
//   pick           an element picked on the frame: the feedback toolbar and its cards, the stills asked for, the
//                  pictures' size as laid out
//   picked-idle    the pick held, nothing touched for 3 s: no redrawing in a loop, nothing asked for
//   drag-start     the toolbar's start chip held and moved back and forth for `--drag` seconds with a hand's pauses:
//                  stills asked for while held, the worst frame, how much longer the drag took than the hand did
//                  (input waiting on the page), memory grown
//   scrub          the play bar dragged back and forth for `--drag` seconds on MOGA 宣传片 (94 s): the same
//   play           MOGA 宣传片 played for 8 s: frames the Studio drew a second, the worst frame
// Each scenario's numbers go to out/ui-budget/<browser>.json; a number past its ceiling fails the run (a time only on a
// machine like the ones its ceiling was set on: scripts/ui-perf/machine.ts).
//   pnpm web:build && node scripts/ui-budget.ts [--browser chromium|ipad] [--drag 10] [--project sample] [--dist web/dist]
// With --desktop it measures the desktop app's way instead: `moga serve` on a copy of the project (pnpm studio:web
// first), the Studio its window shows, and MOGA's own memory too (serverMB: the process and the browser it renders in).
import fs from 'node:fs';
import path from 'node:path';
import { boxOf, heldDrag } from './ui-perf/model.ts';
import { judge, machine, type Machine } from './ui-perf/machine.ts';
import { openedInTsx } from './ui-perf/opened.ts';
import {
  REPO,
  UI_PERF,
  conversionLog,
  frameGaps,
  launch,
  openStudio,
  rssPeak,
  serve,
  serveDesktop,
  serverRss,
  watchPerf,
  type Engine,
} from './ui-perf/studio.ts';

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1]! : d;
};
const CONFIG = UI_PERF;
const EXPENSIVE = new Set(CONFIG.expensiveOps);
const expensive = (ops: Record<string, number>) => Object.entries(ops).reduce((n, [k, v]) => n + (EXPENSIVE.has(k) ? v : 0), 0);

/** Samples `read` every 200 ms until the returned function is called, which gives the peak. */
const peakOf = (read: () => number | null) => {
  let peak = read();
  const t = setInterval(() => {
    const v = read();
    if (v != null) peak = Math.max(peak ?? 0, v);
  }, 200);
  return () => (clearInterval(t), peak);
};
const engine = arg('--browser', 'chromium') as Engine;
// the desktop app's way: MOGA in a process of its own (`moga serve`), the Studio its window shows; ceilings under
// `scenarios.<browser>-desktop`
const desktop = process.argv.includes('--desktop');
const DRAG = Number(arg('--drag', '10'));
const project = arg('--project', 'sample');
const limits = (CONFIG.scenarios as Record<string, (typeof CONFIG.scenarios)[Engine]>)[desktop ? `${engine}-desktop` : engine] ?? {};
const results: Record<string, Record<string, number | string | null>> = {};
const failed: string[] = [];
/** times past their ceilings on a machine they are not held to (scripts/ui-perf/machine.ts) */
const slow: string[] = [];
let host: Machine | undefined;
const report = (scenario: string, m: Record<string, number | string | null>) => {
  results[scenario] = m;
  const lim = limits[scenario] ?? {};
  for (const [k, v] of Object.entries(m)) {
    const l = lim[k];
    let mark = '';
    if (l && typeof v === 'number') {
      const { verdict, bound } = judge(k, v, l, host);
      mark = `${verdict === 'ok' ? 'ok' : verdict.toUpperCase()} (${bound})`;
      if (verdict !== 'ok') (verdict === 'fail' ? failed : slow).push(`${scenario}.${k} = ${v} (${bound})`);
    }
    console.log(`  ${scenario.padEnd(12)} ${k.padEnd(20)} ${String(v).padStart(8)}  ${mark}`);
  }
};

const { base, close: stop } = desktop
  ? await serveDesktop(project)
  : await serve(path.resolve(REPO, arg('--dist', 'web/dist'))).then(({ base, server }) => ({ base, close: () => server.close() }));
const browser = await launch(engine);
console.log(`ui-budget: ${engine}${desktop ? ', desktop (moga serve)' : ''}, project ${project}`);
try {
  host = await machine(browser);
  const t0 = Date.now();
  const s = await openStudio(browser, base, { engine, project, served: desktop });
  const page = s.page;
  const openMs = Date.now() - t0;
  await page.waitForTimeout(3000);
  const opened = await s.sample();
  // what opening asked MOGA for, past the background chatter: a project read names every file at once, and each
  // used to ask for the project's info and what follows it again (studio/features/live.ts)
  const openOps = s.takeOps();
  const background = new Set(CONFIG.backgroundOps);
  const calls = Object.entries(openOps).reduce((n, [k, v]) => (background.has(k) ? n : n + v), 0);
  report('open', {
    ms: openMs,
    heapMB: opened.heapMB,
    rssMB: opened.rssMB,
    nodes: opened.nodes,
    calls,
    infoCalls: openOps.info ?? 0,
    ...(desktop ? { serverMB: opened.serverMB } : {}),
  });

  const read = await watchPerf(s);
  const gaps = await frameGaps(page);
  const mem = () => s.sample();

  // the sample opens on the film its chapter cards are nested in, in TSX, drawn by the engine's page
  const film = await openedInTsx({
    testIDs: () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-testid^="tab-"]')].map((e) => e.dataset.testid!)),
    why: () => conversionLog(s),
  });
  console.log(`opened on ${film}`);

  const frame = await boxOf(page, 'stage-frame');
  if (!frame) throw new Error('no preview on screen');
  const engineFrame = (frame: number) =>
    s.stage()?.evaluate(async (frame) => {
      // the engine's page draws into its canvas: the frame drawn again and read at once (a WebGPU canvas keeps its
      // picture only until the task ends), a small copy of it, and where its ground is not
      const c = document.getElementById('stage');
      const w = window as unknown as { MOGA?: { drawn?: unknown }; renderFrameIndex?: (n: number) => Promise<void> };
      if (!(c instanceof HTMLCanvasElement) || !w.MOGA?.drawn) return [];
      await w.renderFrameIndex!(frame);
      const W = 96,
        H = Math.round((96 * c.height) / c.width);
      const g = new OffscreenCanvas(W, H).getContext('2d')!;
      g.drawImage(c, 0, 0, W, H);
      const px = g.getImageData(0, 0, W, H).data;
      // the ground: the colour most of the frame has
      const count = new Map<number, number>();
      for (let i = 0; i < px.length; i += 4) {
        const k = ((px[i]! >> 4) << 8) | ((px[i + 1]! >> 4) << 4) | (px[i + 2]! >> 4);
        count.set(k, (count.get(k) ?? 0) + 1);
      }
      const k = [...count].sort((a, b) => b[1] - a[1])[0]![0];
      const ground = [((k >> 8) << 4) + 8, (((k >> 4) & 15) << 4) + 8, ((k & 15) << 4) + 8];
      const marks: [number, number][] = [];
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          if (Math.abs(px[i]! - ground[0]!) + Math.abs(px[i + 1]! - ground[1]!) + Math.abs(px[i + 2]! - ground[2]!) > 60)
            marks.push([(x + 0.5) / W, (y + 0.5) / H]);
        }
      return marks;
    }, frame);
  // the film's first frame is empty: the pick presses what the frame at 2 s draws nearest this point
  const aim = { x: 0.6, y: 0.45 };
  // the clock takes a time typed over the one it shows (it counts time unless asked for frames)
  await page.locator('[data-testid="clock"]').first().click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('0:02');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1000);
  const marks = (await engineFrame(60)) ?? [];
  const near = marks.toSorted((a, b) => Math.hypot(a[0] - aim.x, a[1] - aim.y) - Math.hypot(b[0] - aim.x, b[1] - aim.y))[0];
  if (!near) throw new Error('the engine page drew nothing at 2 s');
  const at = { x: near[0], y: near[1] };
  s.takeOps();
  const p0 = Date.now();
  await page.mouse.click(frame.x + frame.width * at.x, frame.y + frame.height * at.y);
  // a pick shows the pick toolbar by the hand; its 批注 opens the words, with the picked cards (feedback.md#pick-toolbar)
  await page.locator('[data-testid="pick-toolbar"]').first().waitFor({ timeout: 15_000 });
  const toolbarMs = Date.now() - p0;
  await page.locator('[data-testid="pick-comment"]').first().click();
  await page.locator('[data-testid="toolbar-cards"]').first().waitFor({ timeout: 15_000 });
  await page.waitForTimeout(2500);
  const picked = await mem();
  report('pick', {
    toolbarMs,
    stills: s.takeOps().still ?? 0,
    drawnMP: picked.drawnMP,
    biggestDrawnMP: picked.biggestDrawnMP,
    biggestDrawn: picked.biggestDrawn,
  });

  // picked and left alone, once what the pick asked for is in (the cards' pictures, and their entrance): on WebKit
  // they come later, and their arrival is not idle work. A picture still being drawn is not quiet: the cards are cut
  // from the frame's still once it is answered, seconds later on a slow machine
  for (let quiet = 0, n = 0; quiet < 2 && n < 20; n++) {
    await page.waitForTimeout(500);
    quiet = [...Object.keys(s.takeOps()), ...s.openOps()].some((k) => EXPENSIVE.has(k)) ? 0 : quiet + 1;
  }
  await page.waitForTimeout(1000);
  s.takeOps();
  const i0 = Date.now();
  await page.mouse.move(2, 2);
  await page.waitForTimeout(3000);
  const idle = (await read(i0)).filter((x) => x.at > i0 + 200);
  const parts: Record<string, number> = {};
  for (const x of idle) for (const [k, n] of Object.entries(x.dom ?? {})) parts[k] = (parts[k] ?? 0) + n;
  const dom = Object.values(parts).reduce((a, b) => a + b, 0);
  const busiest = Object.entries(parts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k, n]) => `${k} ${n}`)
    .join(', ');
  report('picked-idle', {
    domPerSecond: Math.round(dom / Math.max(1, idle.length)),
    longMs: idle.reduce((n, x) => n + (x.longMs ?? 0), 0),
    expensiveOps: expensive(s.takeOps()),
    busiest,
  });

  // a held drag, as a hand does it: moves of a few pixels, a pause after each, back and forth
  const held = async (name: string, at: { x: number; y: number }, dx: number) => {
    const pause = 250;
    const moves = Math.max(4, Math.round((DRAG * 1000) / (pause + 50)));
    const before = await mem();
    s.takeOps();
    s.takeAsks();
    const mark = await gaps.mark();
    const d0 = Date.now();
    const peak = rssPeak(engine);
    const serverPeak = peakOf(serverRss);
    await heldDrag(page, at, { moves, dx, pause, back: true });
    const ms = Date.now() - d0;
    const g = await gaps.since(mark);
    const ops = s.takeOps();
    // which ones, with what they were asked: a failed count names its cause in the report
    const asked = [...s.takeAsks()].filter(([k]) => EXPENSIVE.has(k.split(' ')[0]!)).map(([k, n]) => `${k.slice(0, 160)} ×${n}`);
    await page.waitForTimeout(1500);
    const peakMB = peak();
    const serverPeakMB = serverPeak();
    const after = await mem();
    const secs = Math.max(0.001, ms / 1000);
    report(name, {
      expensiveOps: expensive(ops),
      stills: ops.still ?? 0,
      worstFrameMs: Math.round(Math.max(0, ...g)),
      framesPerSecond: Math.round(g.length / secs),
      // how much longer the drag took than the hand's own moves and pauses: input waiting on a busy page
      lag: +(ms / (moves * pause)).toFixed(2),
      heapGrowthMB: before.heapMB != null && after.heapMB != null ? +(after.heapMB - before.heapMB).toFixed(1) : null,
      // the most the page processes held during the drag, over what they held before it
      rssPeakGrowthMB: before.rssMB != null && peakMB != null ? peakMB - before.rssMB : null,
      biggestDrawnMP: after.biggestDrawnMP,
      ...(asked.length ? { expensiveAsked: asked.join('; ') } : {}),
      // the desktop's MOGA: the most it held while the drag asked it for things (its renderer's stills)
      ...(desktop ? { serverPeakMB } : {}),
    });
  };
  const from = await boxOf(page, 'toolbar-range-from');
  if (!from) throw new Error('no start chip on the feedback toolbar');
  await held('drag-start', { x: from.x + from.width / 2, y: from.y + from.height / 2 }, 4);

  // MOGA 宣传片, the 94 s film the sample opens on: scrubbed, then played
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  const bar = await boxOf(page, 'playbar');
  if (!bar) throw new Error('no play bar');
  await held('scrub', { x: bar.x + bar.width * 0.2, y: bar.y + bar.height / 2 }, Math.max(2, Math.round((bar.width * 0.6) / Math.round((DRAG * 1000) / 300))));

  await page.mouse.click(bar.x + bar.width * 0.05, bar.y + bar.height / 2);
  await page.waitForTimeout(1500);
  const pl = await gaps.mark();
  const pt = Date.now();
  await page.locator('[data-testid="play"]').first().click();
  await page.waitForTimeout(8000);
  const pg = await gaps.since(pl);
  const playMs = Date.now() - pt;
  await page.locator('[data-testid="play"]').first().click();
  const played = await mem();
  report('play', {
    framesPerSecond: Math.round(pg.length / (playMs / 1000)),
    worstFrameMs: Math.round(Math.max(0, ...pg)),
    late: pg.filter((x) => x > 50).length,
    rssMB: played.rssMB,
    ...(desktop ? { serverMB: played.serverMB } : {}),
  });
  if (s.errors.length) failed.push(`page errors: ${s.errors.join(' | ')}`);
  if (s.crashed()) failed.push('the tab crashed');
  await s.close();
} finally {
  await browser.close();
  await stop();
}
const out = path.join(REPO, 'out/ui-budget', `${engine}${desktop ? '-desktop' : ''}.json`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ engine, project, drag: DRAG, machine: host, results, failed, slow }, null, 2));
if (slow.length) console.log(`\nSLOW (not failed: ${host?.why}):\n  ${slow.join('\n  ')}`);
console.log(failed.length ? `\nFAIL:\n  ${failed.join('\n  ')}` : '\nok: every scenario within bench/ui-perf.json');
console.log(`numbers: ${path.relative(REPO, out)}`);
process.exit(failed.length ? 1 : 0);
