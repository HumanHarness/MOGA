// The UI fuzzer: a person's random use of the Studio, thousands of steps long, in a real browser, held to the ceilings
// in bench/ui-perf.json. It walks the model of what can be done in the project window (scripts/ui-perf/model.ts:
// pick on the frame, drag the feedback toolbar's start chip, scrub, play, resize panels, …) with a seeded random
// draw, and after every step and at every checkpoint asks what the page costs (scripts/ui-perf/studio.ts):
//   every step   the page did not crash or throw; no frame waited longer than `stepGapMs`; a held drag asked for at
//                most `dragExpensiveOps` expensive operations (stills, sheets, previews: work for when the hand settles,
//                not for every move); the pictures on screen are not laid out far larger than they are drawn
//                (`drawnMP`, `biggestDrawnMP`) and canvases hold at most `canvasMP`
//   checkpoints  every `--every` steps, the pick let go and the page left alone: in 2 s idle it changes the DOM at
//                most `idleDomPerSecond` times a second, runs at most `idleLongMs` of long work and asks for no
//                expensive operation (nothing redraws in a loop); memory (the JS heap after a collection, the page
//                processes' RSS) stays at most `heapGrowthMB` / `rssGrowthMB` above the first checkpoints over the
//                last three, and the page processes never hold more than `rssMB`; with --desktop, the same for the
//                desktop app's MOGA (`serverMB`, `serverGrowthMB`: `moga serve` and the browser it renders in)
// A failure keeps the run: out/ui-fuzz/<browser>-<seed>/repro.json (the steps taken, which `--replay` runs again
// exactly), report.json (every step's cost) and failure.png; it then tries the last `--tail` steps alone from a fresh
// Studio and, when they fail the same way, keeps them as repro.min.json.
//   pnpm web:build && node scripts/ui-fuzz.ts [--browser chromium|ipad] [--seed 1] [--steps 300] [--every 25]
//     [--project sample] [--dist web/dist] [--replay out/ui-fuzz/…/repro.json] [--tail 12] [--without action,…]
//     [--keep-going: note every failure and go on, for a long exploring run]
// --hands walks presses, drags, wheels and keys with something else happening while they are held
// (scripts/ui-perf/hands-model.ts, #1804) on a small project of two TSX compositions (hands-project.ts), and holds every
// step to scripts/ui-perf/hands-check.ts: nothing left held, no more changes than the step has reasons for, and at every
// checkpoint, undone to the bottom the project is what it started as, and redone to the top what the hands left.
// --nodes walks the TSX panels instead (scripts/ui-perf/nodes-model.ts; docs/decisions/nodes.md §9 and TB15) on a copy
// of examples/tobs with a 200-node layer (scripts/ui-perf/nodes-project.ts), and at every checkpoint also holds the graph
// view's DOM elements and event listeners to a bound proportional to the boxes it shows (`graphDomPerBox`, …), and each
// press or link to its time (`actionMs`): bench/ui-perf.json "nodes".
import fs from 'node:fs';
import path from 'node:path';
import { ACTIONS, nextStep, rng, type Action, type Step } from './ui-perf/model.ts';
import { HAND_ACTIONS, layOut } from './ui-perf/hands-model.ts';
import { hands } from './ui-perf/hands-check.ts';
import { handsProject } from './ui-perf/hands-project.ts';
import { NODE_ACTIONS, graphCost, type GraphCost } from './ui-perf/nodes-model.ts';
import { nodesProject } from './ui-perf/nodes-project.ts';
import { machine } from './ui-perf/machine.ts';
import { REPO, UI_PERF, frameGaps, launch, openStudio, serve, serveDesktop, watchPerf, type Engine, type Sample } from './ui-perf/studio.ts';

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1]! : d;
};
type Limits = {
  stepGapMs: number;
  dragExpensiveOps: number;
  idleDomPerSecond: number;
  idleLongMs: number;
  idleExpensiveOps: number;
  heapGrowthMB: number | null;
  rssGrowthMB: number | null;
  rssMB: number | null;
  /** the desktop app's MOGA (`--desktop`): its process and the browser it renders in */
  serverMB?: number | null;
  serverGrowthMB?: number | null;
  drawnMP: number;
  biggestDrawnMP: number;
  canvasMP: number;
};
/** The TSX panels' own bounds (--nodes): the graph view's DOM and listeners per box shown, above a base, and the most
 * time one press or link of an action may take, by action. */
type NodeLimits = { graphDomBase: number; graphDomPerBox: number; graphListenersBase: number; graphListenersPerBox: number; actionMs: Record<string, number> };
const CONFIG = UI_PERF;
const EXPENSIVE = new Set(CONFIG.expensiveOps);
/** what the Studio asks for every few seconds whatever happens (presence, the cloud's state): not a sign it is busy */
const BACKGROUND = new Set(CONFIG.backgroundOps);
const expensive = (ops: Record<string, number>) => Object.entries(ops).reduce((n, [k, v]) => n + (EXPENSIVE.has(k) ? v : 0), 0);

export type Failure = { step: number; check: string; detail: string };
export type StepCost = Step & { ms: number; worstGapMs: number; ops: Record<string, number>; sample?: Sample };
export type Checkpoint = {
  step: number;
  sample: Sample;
  idle: { domPerSecond: number; longMs: number; ops: Record<string, number>; busiest: string };
  graph?: GraphCost | null;
};

/** Runs `steps` (or draws `count` of them from `seed`) on a fresh Studio and checks every one; the first failure stops it. */
export async function fuzz(opts: {
  engine: Engine;
  base: string;
  project: string;
  seed: number;
  count: number;
  every: number;
  steps?: Step[];
  /** record failures and go on (a crash still stops) */
  keepGoing?: boolean;
  /** actions never drawn (a known failure set aside while the rest is explored) */
  without?: ReadonlySet<string>;
  limits?: Limits;
  /** `base` is the desktop app's MOGA (serveDesktop) */
  served?: boolean;
  /** walk the TSX panels (nodes-model.ts) and hold the graph view to its bounds */
  nodes?: boolean;
  /** walk the hands' model (hands-model.ts) and hold every step to hands-check.ts */
  hands?: boolean;
  log?: (s: string) => void;
}): Promise<{ steps: StepCost[]; checkpoints: Checkpoint[]; failure: Failure | null; failures: Failure[]; shot?: Buffer }> {
  const L = (opts.limits ??
    (opts.served ? { ...CONFIG.fuzz[opts.engine], ...(CONFIG.fuzz as Record<string, object>)[`${opts.engine}-desktop`] } : CONFIG.fuzz[opts.engine])) as Limits;
  const log = opts.log ?? (() => {});
  const actions: Action[] = opts.nodes ? NODE_ACTIONS : opts.hands ? HAND_ACTIONS : ACTIONS;
  const ACTION = Object.fromEntries(actions.map((a) => [a.name, a]));
  const N = opts.nodes ? (CONFIG as unknown as { nodes: Record<string, NodeLimits> }).nodes[opts.engine]! : null;
  const browser = await launch(opts.engine);
  const host = await machine(browser);
  const s = await openStudio(browser, opts.base, { engine: opts.engine, project: opts.project, served: opts.served });
  const page = s.page;
  const r = rng(opts.seed);
  const done: StepCost[] = [];
  const checkpoints: Checkpoint[] = [];
  let failure: Failure | null = null;
  const failures: Failure[] = [];
  const fail = (step: number, check: string, detail: string) => {
    failures.push({ step, check, detail });
    if (opts.keepGoing) log(`  ! ${check} at step ${step}: ${detail}`);
    // going on past failures (to see every kind a long run meets) stops only for a crash
    if (!opts.keepGoing || check === 'crash') failure ??= { step, check, detail };
  };
  // a time past its ceiling, on a machine whose times are not held to them (scripts/ui-perf/machine.ts), is only said
  const slow = (step: number, check: string, detail: string) =>
    host.strictTimes ? fail(step, check, detail) : console.log(`  slow (not failed: ${host.why}): ${check} at step ${step}: ${detail}`);
  try {
    await page.waitForTimeout(2000);
    if (opts.hands) await layOut(page);
    const read = await watchPerf(s);
    const gaps = await frameGaps(page);
    const hand = opts.hands ? await hands(s) : null;
    s.takeOps();

    const checkpoint = async (step: number) => {
      // the graph view as the steps left it (the pick let go below takes it back to the composition's graph)
      const graph = N ? await graphCost(page, s.cdp) : null;
      // the pick let go, nothing playing, the pointer away: then the page is left alone
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      const back = await hand?.thereAndBack();
      if (back) fail(step, back.check, back.detail);
      if (failure) return;
      await page.mouse.move(2, 2);
      await page.waitForTimeout(1500);
      // what is still coming in (the project opening, a still answered late on a slow runner) is not idle work, nor is
      // what waits for the Studio to be quiet (studio/background.ts: the library's covers, one at a time, each started
      // only after a while with nothing else going on): the 2 s window is taken once 3 s passed with nothing asked for
      // but `backgroundOps`, and taken again while the window itself asked for something, for up to 60 s. Still busy
      // then, it is a loop when it asked for the same thing (the same operation, the same body) 3 times or more;
      // otherwise it was finishing different pieces of work (a slow runner's covers), and the idle checks are skipped.
      s.takeAsks();
      const until = Date.now() + 60_000;
      let busy = true;
      let idle = { domPerSecond: 0, longMs: 0, ops: {} as Record<string, number>, busiest: '' };
      while (busy && Date.now() < until) {
        for (let quiet = 0; quiet < 6 && Date.now() < until;) {
          await page.waitForTimeout(500);
          quiet = Object.keys(s.takeOps()).some((k) => !BACKGROUND.has(k)) ? 0 : quiet + 1;
        }
        const t0 = Date.now();
        await page.waitForTimeout(2000);
        const secs = (await read(t0)).filter((x) => x.at > t0 + 200);
        const ops = s.takeOps();
        const dom: Record<string, number> = {};
        for (const x of secs) for (const [k, n] of Object.entries(x.dom ?? {})) dom[k] = (dom[k] ?? 0) + n;
        const [busiest, most] = Object.entries(dom).sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
        idle = {
          domPerSecond: Math.round(Object.values(dom).reduce((a, b) => a + b, 0) / Math.max(1, secs.length)),
          longMs: secs.reduce((n, x) => n + (x.longMs ?? 0), 0),
          ops,
          busiest: busiest ? `${busiest} (${most})` : '',
        };
        busy = Object.keys(ops).some((k) => !BACKGROUND.has(k));
      }
      const asked = [...s.takeAsks()].filter(([k]) => !BACKGROUND.has(k.split(' ')[0]!));
      const again = asked.filter(([, n]) => n >= 3).sort((x, y) => y[1] - x[1]);
      if (busy && again.length)
        fail(
          step,
          'busy-loop',
          `never left alone for 60 s, and asked again and again for ${again
            .slice(0, 3)
            .map(([k, n]) => `${k.slice(0, 120)} ×${n}`)
            .join('; ')}`,
        );
      const sample = await s.sample();
      checkpoints.push({ step, sample, idle, graph });
      if (N && graph) {
        log(`    graph view: ${graph.boxes} boxes, ${graph.dom} elements, ${graph.listeners ?? '-'} listeners`);
        const dom = N.graphDomBase + N.graphDomPerBox * graph.boxes;
        if (graph.dom > dom) fail(step, 'graph-dom', `the graph view holds ${graph.dom} elements for ${graph.boxes} boxes (at most ${dom})`);
        const ls = N.graphListenersBase + N.graphListenersPerBox * graph.boxes;
        if (graph.listeners != null && graph.listeners > ls)
          fail(step, 'graph-listeners', `the graph view holds ${graph.listeners} event listeners for ${graph.boxes} boxes (at most ${ls})`);
      }
      log(
        `  checkpoint @${step}: heap ${sample.heapMB ?? '-'} MB, rss ${sample.rssMB ?? '-'} MB${sample.serverMB != null ? `, MOGA ${sample.serverMB} MB` : ''}, idle ${idle.domPerSecond} DOM changes/s, ${idle.longMs} ms long work`,
      );
      if (busy && !again.length) log(`    still finishing ${asked.length} different pieces of work after 60 s: idle not measured`);
      if (!busy && idle.domPerSecond > L.idleDomPerSecond)
        fail(step, 'idle-redraws', `left alone, the page changed its DOM ${idle.domPerSecond} times a second (most in ${idle.busiest})`);
      if (!busy && idle.longMs > L.idleLongMs) slow(step, 'idle-long-work', `left alone, the page ran ${idle.longMs} ms of long main-thread work in 2 s`);
      if (!busy && expensive(idle.ops) > L.idleExpensiveOps) fail(step, 'idle-work', `left alone, the Studio asked for ${JSON.stringify(idle.ops)}`);
      // a leak is memory that stays up: the lowest of the last three checkpoints against the highest of the first two
      // (the first steps load what a session holds anyway: the compositions opened, the stage's pages, frames baked),
      // so memory taken while baking and given back is not one
      if (L.rssMB != null && sample.rssMB != null && sample.rssMB > L.rssMB) fail(step, 'memory', `the page processes hold ${sample.rssMB} MB`);
      if (L.serverMB != null && sample.serverMB != null && sample.serverMB > L.serverMB)
        fail(step, 'memory', `the desktop's MOGA and its renderer hold ${sample.serverMB} MB`);
      if (checkpoints.length >= 5) {
        const warm = checkpoints.slice(0, 2).map((c) => c.sample);
        const last = checkpoints.slice(-3).map((c) => c.sample);
        const grew = (pick: (x: Sample) => number | null) => {
          const base = Math.max(...warm.map(pick).map((v) => v ?? 0));
          const now = Math.min(...last.map(pick).map((v) => v ?? Infinity));
          return { base, now, by: Number.isFinite(now) && base ? now - base : 0 };
        };
        const h = grew((x) => x.heapMB);
        if (L.heapGrowthMB != null && h.by > L.heapGrowthMB)
          fail(step, 'heap-growth', `the JS heap stayed ${h.by.toFixed(0)} MB up over the last three checkpoints (${h.base} → at least ${h.now} MB)`);
        const m = grew((x) => x.rssMB);
        if (L.rssGrowthMB != null && m.by > L.rssGrowthMB)
          fail(step, 'memory-growth', `the page's memory stayed ${m.by} MB up over the last three checkpoints (${m.base} → at least ${m.now} MB)`);
        const sv = grew((x) => x.serverMB);
        if (L.serverGrowthMB != null && sv.by > L.serverGrowthMB)
          fail(step, 'memory-growth', `the desktop's MOGA stayed ${sv.by} MB up over the last three checkpoints (${sv.base} → at least ${sv.now} MB)`);
      }
      checkSample(step, sample);
    };
    const checkSample = (step: number, x: Sample) => {
      if (x.drawnMP > L.drawnMP) fail(step, 'pictures-drawn', `pictures laid out at ${x.drawnMP} megapixels in all (largest ${x.biggestDrawn})`);
      if (x.biggestDrawnMP > L.biggestDrawnMP) fail(step, 'picture-oversize', `one picture laid out at ${x.biggestDrawnMP} megapixels: ${x.biggestDrawn}`);
      if (x.canvasMP > L.canvasMP) fail(step, 'canvas-pixels', `${x.canvases} canvases hold ${x.canvasMP} megapixels`);
    };

    await checkpoint(0);
    const total = opts.steps?.length ?? opts.count;
    for (let i = 1; i <= total && !failure; i++) {
      const step = opts.steps?.[i - 1] ?? (await nextStep(page, r, opts.without, actions));
      const a = ACTION[step.action];
      if (!a) throw new Error(`no action ${step.action}`);
      const mark = await gaps.mark();
      s.takeOps();
      const t0 = Date.now();
      let ranMs = 0;
      try {
        await a.run(page, step.params);
        ranMs = Date.now() - t0;
      } catch (e) {
        // what was on screen when it was planned can go before it runs (a toolbar closing): a step that missed
        log(`  step ${i} ${step.action} missed: ${(e as Error).message.split('\n')[0]}`);
      }
      // what the step started: its answers and redraws
      await page.waitForTimeout(300);
      const ms = Date.now() - t0;
      const g = await gaps.since(mark);
      const ops = s.takeOps();
      const cost: StepCost = { ...step, ms, worstGapMs: Math.round(Math.max(0, ...g)), ops };
      if (a.drag) cost.sample = await s.sample();
      done.push(cost);
      if (s.crashed()) fail(i, 'crash', `the tab crashed during ${step.action}`);
      if (s.errors.length) fail(i, 'page-error', s.errors.splice(0).join(' | '));
      const left = s.crashed() ? null : await hand?.after(step);
      if (left) fail(i, left.check, left.detail);
      const budget = N?.actionMs[step.action];
      if (budget != null && ranMs > budget) slow(i, 'step-time', `${step.action} ${JSON.stringify(step.params)} took ${ranMs} ms (at most ${budget})`);
      if (cost.worstGapMs > L.stepGapMs) slow(i, 'frozen', `${step.action} ${JSON.stringify(step.params)} held a frame back ${cost.worstGapMs} ms`);
      if (a.drag && expensive(ops) > L.dragExpensiveOps)
        fail(
          i,
          'drag-work',
          `${step.action} ${JSON.stringify(step.params)} asked for ${JSON.stringify(Object.fromEntries(Object.entries(ops).filter(([k]) => EXPENSIVE.has(k))))} while held`,
        );
      if (cost.sample) checkSample(i, cost.sample);
      if (i % 10 === 0 || failure)
        log(`  step ${i}/${total} ${step.action}: ${ms} ms, worst frame ${cost.worstGapMs} ms${Object.keys(ops).length ? ' ' + JSON.stringify(ops) : ''}`);
      if (!failure && i % opts.every === 0) await checkpoint(i);
    }
    if (!failure && total % opts.every) await checkpoint(total);
    const shot = (failure || failures.length) && !s.crashed() ? await page.screenshot().catch(() => undefined) : undefined;
    return { steps: done, checkpoints, failure: failure ?? failures[0] ?? null, failures, shot };
  } finally {
    await s.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

if (import.meta.main) {
  const engine = arg('--browser', 'chromium') as Engine;
  const replay = arg('--replay', '');
  const kept = replay
    ? (JSON.parse(fs.readFileSync(replay, 'utf8')) as { engine: Engine; project: string; seed: number; steps: Step[]; every?: number; desktop?: boolean })
    : null;
  const seed = kept?.seed ?? Number(arg('--seed', String(Date.now() % 100000)));
  const nodes = process.argv.includes('--nodes') || (kept as { nodes?: boolean } | null)?.nodes === true;
  // a fresh copy each run: the 200-node layer is written, not kept in the repository
  const byHand = process.argv.includes('--hands') || (kept as { hands?: boolean } | null)?.hands === true;
  const project = nodes ? nodesProject() : byHand ? handsProject() : (kept?.project ?? arg('--project', 'sample'));
  const every = Number(arg('--every', String(kept?.every ?? 25)));
  const count = Number(arg('--steps', '300'));
  const tail = Number(arg('--tail', '12'));
  const keepGoing = process.argv.includes('--keep-going');
  const without = new Set(arg('--without', '').split(',').filter(Boolean));
  const browserName = kept?.engine ?? engine;
  // the desktop app's way: MOGA in a process of its own (`moga serve` on a copy of the project), its Studio
  const desktop = process.argv.includes('--desktop') || kept?.desktop === true;
  const outDir = path.join(
    REPO,
    'out/ui-fuzz',
    `${browserName}${desktop ? '-desktop' : ''}${nodes ? '-nodes' : byHand ? '-hands' : ''}-${seed}${replay ? '-replay' : ''}`,
  );
  const { base, close: stop } = desktop
    ? await serveDesktop(project)
    : await serve(path.resolve(REPO, arg('--dist', 'web/dist'))).then(({ base, server }) => ({ base, close: () => server.close() }));
  const log = (m: string) => console.log(m);
  console.log(`ui-fuzz: ${browserName}, project ${project}, seed ${seed}, ${kept ? `${kept.steps.length} steps replayed` : `${count} steps`}`);
  let code = 0;
  try {
    const t0 = Date.now();
    const run = await fuzz({
      engine: browserName,
      base,
      project,
      seed,
      count,
      every,
      steps: kept?.steps,
      without,
      keepGoing,
      served: desktop,
      nodes,
      hands: byHand,
      log,
    });
    fs.mkdirSync(outDir, { recursive: true });
    const steps: Step[] = run.steps.map(({ action, params }) => ({ action, params }));
    fs.writeFileSync(
      path.join(outDir, 'report.json'),
      JSON.stringify(
        { engine: browserName, project, seed, failure: run.failure, failures: run.failures, checkpoints: run.checkpoints, steps: run.steps },
        null,
        2,
      ),
    );
    const byAction: Record<string, { n: number; worstGapMs: number; ops: number }> = {};
    for (const st of run.steps) {
      const b = (byAction[st.action] ??= { n: 0, worstGapMs: 0, ops: 0 });
      b.n++;
      b.worstGapMs = Math.max(b.worstGapMs, st.worstGapMs);
      b.ops += expensive(st.ops);
    }
    console.log(`\n${run.steps.length} steps in ${Math.round((Date.now() - t0) / 1000)} s`);
    for (const [k, b] of Object.entries(byAction).sort())
      console.log(`  ${k.padEnd(18)} ×${String(b.n).padStart(4)}  worst frame ${String(b.worstGapMs).padStart(5)} ms  expensive ops ${b.ops}`);
    if (run.failure) {
      code = 1;
      const f = run.failure;
      fs.writeFileSync(
        path.join(outDir, 'repro.json'),
        JSON.stringify({ engine: browserName, project, seed, every, desktop, nodes, hands: byHand, failure: f, steps }, null, 2),
      );
      if (run.shot) fs.writeFileSync(path.join(outDir, 'failure.png'), run.shot);
      console.log(`\nFAIL ${f.check} at step ${f.step}: ${f.detail}`);
      console.log(`  repro: node scripts/ui-fuzz.ts --replay ${path.relative(REPO, path.join(outDir, 'repro.json'))}`);
      // the last steps alone, from a fresh Studio: most failures need only the few steps before them
      if (!kept && f.step > tail) {
        const last = steps.slice(Math.max(0, f.step - tail), f.step);
        const again = await fuzz({
          engine: browserName,
          base,
          project,
          seed,
          count: last.length,
          every: 1e9,
          steps: last,
          served: desktop,
          nodes,
          hands: byHand,
        });
        if (again.failure?.check === f.check) {
          fs.writeFileSync(
            path.join(outDir, 'repro.min.json'),
            JSON.stringify({ engine: browserName, project, seed, every: 1e9, desktop, nodes, hands: byHand, failure: again.failure, steps: last }, null, 2),
          );
          console.log(`  the last ${last.length} steps alone fail the same way: ${path.relative(REPO, path.join(outDir, 'repro.min.json'))}`);
        } else console.log(`  the last ${last.length} steps alone do not fail: the whole run is the repro`);
      }
    } else console.log('\nok: every step and checkpoint within bench/ui-perf.json');
    console.log(`report: ${path.relative(REPO, path.join(outDir, 'report.json'))}`);
  } finally {
    await stop();
  }
  process.exit(code);
}
