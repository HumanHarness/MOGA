// Diagnosis scaffold: where the time and the memory go, measured the same way every time (runtime/diag.ts spans).
//   node scripts/diag.ts render  [--comp=teaser] [--spans=a,b] [--delays=0,5,10] [--runs=3]
//       causal profile of a render: each span gets each delay (ms, per call) in turn, a fresh cold render each run;
//       ranks the spans by how many seconds of render one more millisecond in them costs (on the critical path: about
//       frames/workers ms or more; off it: about 0), and writes the baseline run's trace to out/diag/render.json
//   node scripts/diag.ts play    [--tracks=4] [--size=1280x720] [--fps=30] [--spans=a,b] [--delays=0,5,10] [--runs=3] [--query=draw=webgl]
//       the same for playing on the stage: footage tracks in a grid, played for a few seconds; ranks the spans by how
//       many painted frames per second one more millisecond costs; the trace goes to out/diag/play.json
//   node scripts/diag.ts memory  [--comps=6] [--rounds=4]
//       one stage opening compositions one after another (footage and sound in each), as a person switching tabs
//       does: memory of the whole browser after each round, so memory that is never given back shows as a climb
//   node scripts/diag.ts seek    [--minutes=10] [--size=1920x1080] [--fps=30] [--clip=path] [--seeks=20] [--drags=3] [--via=scrub|stills]
//       a long clip, paused, as a person jumps and drags the playhead (nothing of it decoded before): for each random
//       jump, the milliseconds until the still of that frame is on screen; for each 2 s drag across a tenth of the
//       clip, how many new pictures per second the layer shows, how many frames the picture trails the playhead
//       (median, p95), and how long the last frame takes to show after the pointer stops. --via=scrub moves the
//       playhead as the Studio does (MOGA.scrub: frames decoded in the page); stills, as a render does (renderFrame)
// Spans and their names are in runtime/diag.ts. Results go to out/diag/<what>.json and print as a table.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const REPO = path.resolve(import.meta.dirname, '..');
const OUT = path.join(REPO, 'out/diag');
const [what = 'render', ...rest] = process.argv.slice(2);
const arg = (k: string, d: string) => rest.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const list = (k: string, d: string) => arg(k, d).split(',').filter(Boolean);
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const fresh = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-diag-'));
  fs.cpSync(path.join(REPO, 'examples/tobs'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  return dir;
};

/** Memory (MB) of a process and everything under it. */
function treeMB(root: number) {
  const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,rss='])
    .toString()
    .trim()
    .split('\n')
    .map((l) => l.trim().split(/\s+/).map(Number));
  const mine = new Set([root]);
  for (let grew = true; grew;) {
    grew = false;
    for (const [pid, ppid] of rows)
      if (mine.has(ppid) && !mine.has(pid)) {
        mine.add(pid);
        grew = true;
      }
  }
  return Math.round(rows.filter(([pid]) => mine.has(pid)).reduce((s, r) => s + r[2], 0) / 1024);
}

/** A table of spans ranked by cost per millisecond added: the slope of the measure against the delay. */
function rank(unit: string, base: number[], rows: { span: string; delay: number; value: number }[]) {
  const b = median(base);
  const by = new Map<string, { delay: number; value: number }[]>();
  for (const r of rows) (by.get(r.span) ?? by.set(r.span, []).get(r.span)!).push(r);
  const ranked = [...by]
    .map(([span, rs]) => {
      // least squares through the baseline point
      const pts = [{ delay: 0, value: b }, ...rs];
      const mx = pts.reduce((s, p) => s + p.delay, 0) / pts.length;
      const my = pts.reduce((s, p) => s + p.value, 0) / pts.length;
      const slope = pts.reduce((s, p) => s + (p.delay - mx) * (p.value - my), 0) / pts.reduce((s, p) => s + (p.delay - mx) ** 2, 0);
      return { span, slope: +slope.toFixed(4), at: Object.fromEntries(rs.map((r) => [r.delay + ' ms', r.value])) };
    })
    .sort((x, y) => Math.abs(y.slope) - Math.abs(x.slope));
  console.log(`baseline ${b} ${unit} (runs: ${base.join(', ')})`);
  for (const r of ranked) console.log(`${r.span.padEnd(18)} ${String(r.slope).padStart(9)} ${unit}/ms   ${JSON.stringify(r.at)}`);
  return { baseline: b, runs: base, ranked };
}

async function oneRender(comp: string) {
  const { createContext } = await import('../ops/context.ts');
  const { registry } = await import('../ops/registry.ts');
  const diag = await import('../runtime/diag.ts');
  const dir = fresh();
  const t0 = performance.now();
  const r: any = await registry.run('render', { composition: comp, theme: 'light', out: `out/${comp}.mp4` }, createContext(dir));
  const seconds = +((performance.now() - t0) / 1000).toFixed(2);
  fs.rmSync(dir, { recursive: true, force: true });
  return { seconds, frames: r.frames, summary: diag.summary(), trace: diag.trace() };
}

async function render() {
  const comp = arg('comp', 'teaser');
  const spans = list('spans', 'render.paint,render.grab,render.write');
  const delays = list('delays', '5,10').map(Number);
  const runs = Number(arg('runs', '3'));
  // each run its own process: the spans and delays are read when runtime/diag.ts loads
  const child = (spec: string) => {
    const r = spawnSync(process.execPath, [process.argv[1], '_render', `--comp=${comp}`], {
      env: { ...process.env, MOGA_DIAG: spec },
      encoding: 'utf8',
      maxBuffer: 1 << 28,
    });
    const line = r.stdout.trim().split('\n').at(-1)!;
    if (r.status) throw new Error(r.stderr);
    return JSON.parse(line);
  };
  const base: number[] = [];
  let first: any;
  for (let i = 0; i < runs; i++) {
    const r = child('1');
    first ??= r;
    base.push(r.seconds);
  }
  const rows: { span: string; delay: number; value: number }[] = [];
  for (const span of spans)
    for (const delay of delays) rows.push({ span, delay, value: median(Array.from({ length: runs }, () => child(`${span}:${delay}`).seconds)) });
  console.log(`render ${comp}: ${first.frames} frames; seconds of render per ms added to one call of the span`);
  const table = rank('s', base, rows);
  console.log('spans (baseline run):', JSON.stringify(first.summary));
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'render.json'), JSON.stringify({ comp, frames: first.frames, ...table, summary: first.summary, traceEvents: first.trace }));
}

/** A project with `comps` compositions, each `tracks` footage layers in a grid (and a sound), clips w×h at fps. */
function footageProject(comps: number, tracks: number, w: number, h: number, fps: number) {
  const dir = fresh();
  const media = path.join(dir, 'media');
  fs.mkdirSync(media, { recursive: true });
  const clips = Math.max(tracks, comps);
  for (let i = 0; i < clips; i++) {
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `testsrc2=size=${w}x${h}:rate=${fps}:duration=6,hue=h=${i * 40}`,
      '-c:v',
      'libx264',
      '-g',
      String(fps),
      '-pix_fmt',
      'yuv420p',
      path.join(media, `c${i}.mp4`),
    ]);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${300 + i * 40}:duration=6`, path.join(media, `c${i}.wav`)]);
  }
  const cols = Math.ceil(Math.sqrt(tracks));
  const rows = Math.ceil(tracks / cols);
  for (let c = 0; c < comps; c++) {
    const layers = Array.from({ length: tracks }, (_, k) => ({
      id: 'v' + k,
      type: 'video',
      props: {
        src: `/media/c${(c + k) % clips}.mp4`,
        x: ((k % cols) + 0.5) * (w / cols),
        y: (Math.floor(k / cols) + 0.5) * (h / rows),
        w: w / cols,
        h: h / rows,
      },
    }));
    const doc = {
      version: 1,
      meta: { width: w, height: h, fps, theme: 'dark', sounds: [{ src: `/media/c${c % clips}.wav`, at: 0 }] },
      scenes: [{ id: 's', start: 0, end: 6, layers }],
    };
    fs.writeFileSync(path.join(dir, 'compositions', `d${c}.json`), JSON.stringify(doc));
  }
  return dir;
}

async function stagePage(dir: string, search: string, w: number, h: number) {
  const { chromium } = await import('playwright');
  const { createContext } = await import('../ops/context.ts');
  const { createStageHandler, listen } = await import('../ops/stage-server.ts');
  const server = await listen(createStageHandler(createContext(dir).project), 0);
  const browser = await chromium.launch({
    ...(process.platform === 'darwin' ? { channel: 'chromium' } : {}),
    args: ['--autoplay-policy=no-user-gesture-required'],
  });
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  // a machine without a hardware decoder decodes in software, so the profile still runs (and says so)
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html?decode=any${search}`);
  const load = async (comp: string) => {
    await page.evaluate((c) => postMessage(JSON.stringify({ type: 'load', composition: c }), '*'), comp);
    await page.waitForFunction(() => typeof window.TOTAL === 'number' && window.TOTAL > 0);
  };
  return {
    page,
    load,
    async close() {
      await browser.close();
      server.close();
    },
  };
}

async function play() {
  const tracks = Number(arg('tracks', '4'));
  const [w, h] = arg('size', '1280x720').split('x').map(Number);
  const fps = Number(arg('fps', '30'));
  const spans = list('spans', 'stage.paint,footage.frame,footage.draw,host.time');
  const delays = list('delays', '5,10').map(Number);
  const runs = Number(arg('runs', '3'));
  // more of the stage page's query, to compare ways of playing (for instance --query=draw=webgl)
  const query = arg('query', '') && '&' + arg('query', '');
  const dir = footageProject(1, tracks, w, h, fps);
  const once = async (spec: string) => {
    const s = await stagePage(dir, `&diag=${encodeURIComponent(spec)}${query}`, w, h);
    await s.load('d0');
    const r = await s.page.evaluate(async () => {
      let painted = 0;
      let onTime = 0;
      let all = 0;
      document.addEventListener('moga:frame', (e) => {
        const d = (e as CustomEvent).detail as { n: number; target: number; painted: boolean };
        all++;
        if (d.painted) painted++;
        if (d.n === d.target) onTime++;
      });
      // counted from when the clock starts (after the clips are open and their first frames decoded)
      let t0 = 0;
      await new Promise<void>((done) =>
        window.MOGA.play(0.5, (t) => {
          if (!t0) [t0, painted, onTime, all] = [performance.now(), 0, 0, 0];
          if (t === null) done();
        }),
      );
      const s = (performance.now() - t0) / 1000;
      return { paintedPerSecond: painted / s, onTime: all ? onTime / all : 0, diag: (window as any).MOGA_DIAG };
    });
    const trace = await s.page.evaluate(() => (window as any).MOGA_DIAG.trace());
    const summary = await s.page.evaluate(() => (window as any).MOGA_DIAG.summary());
    await s.close();
    return { fps: +(r.paintedPerSecond / tracks).toFixed(2), onTime: +r.onTime.toFixed(3), trace, summary };
  };
  // a first play opens the clips' indexes on the stage server: not counted
  await once('1');
  const base: number[] = [];
  let first: any;
  for (let i = 0; i < runs; i++) {
    const r = await once('1');
    first ??= r;
    base.push(r.fps);
  }
  const rows: { span: string; delay: number; value: number }[] = [];
  for (const span of spans)
    for (const delay of delays) {
      const got: number[] = [];
      for (let i = 0; i < runs; i++) got.push((await once(`${span}:${delay}`)).fps);
      rows.push({ span, delay, value: median(got) });
    }
  console.log(`play ${tracks} × ${w}x${h}@${fps}: painted frames per second per track, per ms added to one call of the span`);
  const table = rank('fps', base, rows);
  console.log('on time (baseline):', first.onTime, ' spans:', JSON.stringify(first.summary));
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'play.json'), JSON.stringify({ tracks, size: [w, h], fps, ...table, summary: first.summary, traceEvents: first.trace }));
  fs.rmSync(dir, { recursive: true, force: true });
}

async function seek() {
  const [w, h] = arg('size', '1920x1080').split('x').map(Number);
  const fps = Number(arg('fps', '30'));
  const minutes = Number(arg('minutes', '10'));
  const dir = fresh();
  const media = path.join(dir, 'media');
  fs.mkdirSync(media, { recursive: true });
  const clip = path.join(media, 'long.mp4');
  if (arg('clip', '')) fs.symlinkSync(path.resolve(arg('clip', '')), clip);
  else
    // a key frame every 2 s, as cameras and screen recorders write them
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `testsrc2=size=${w}x${h}:rate=${fps}:duration=${minutes * 60}`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-g',
      String(fps * 2),
      '-pix_fmt',
      'yuv420p',
      clip,
    ]);
  const secs = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', clip]).toString());
  const doc = {
    version: 1,
    meta: { width: w, height: h, fps, theme: 'dark' },
    scenes: [{ id: 's', start: 0, end: secs, layers: [{ id: 'v', type: 'video', props: { src: '/media/long.mp4', x: w / 2, y: h / 2, w, h } }] }],
  };
  fs.writeFileSync(path.join(dir, 'compositions', 'long.json'), JSON.stringify(doc));
  const s = await stagePage(dir, '', 960, 540);
  const t0 = performance.now();
  await s.load('long');
  const opened = performance.now() - t0;
  const r = await s.page.evaluate(
    async ({ secs, fps, seeks, drags, via }) => {
      // which frame's still the layer shows, and since when
      const shown: [number, number][] = [];
      const note = (el: Element) => {
        const m = el instanceof HTMLImageElement && el.complete ? /[?&]n=(\d+)/.exec(el.src) : null;
        if (m && Number(m[1]) !== shown.at(-1)?.[0]) shown.push([Number(m[1]), performance.now()]);
      };
      // a still is put in when it has arrived (a new <img>), or loaded in place
      new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((x) => note(x as Element)))).observe(document.body, {
        childList: true,
        subtree: true,
      });
      document.addEventListener('load', (e) => note(e.target as Element), true);
      document.addEventListener('moga:frame', (e) => {
        const d = (e as CustomEvent).detail as { n: number; painted: boolean };
        if (d.painted && d.n !== shown.at(-1)?.[0]) shown.push([d.n, performance.now()]);
      });
      const go = (t: number) => (via === 'scrub' ? window.MOGA.scrub(t) : window.renderFrame(t));
      const until = async (n: number) => {
        const a = performance.now();
        while (now() !== n && performance.now() - a < 30000) await new Promise((r) => setTimeout(r, 2));
      };
      const now = () => shown.at(-1)?.[0];
      let seed = 7;
      const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const frames = Math.floor(secs * fps) - 1;
      const jumps: number[] = [];
      for (let i = 0; i < seeks; i++) {
        const n = Math.floor(rand() * frames);
        const a = performance.now();
        await go(n / fps);
        await until(n);
        if (now() !== n) throw new Error(`jump to ${n} shows ${now()}`);
        jumps.push(performance.now() - a);
      }
      const dragged = [];
      for (let d = 0; d < drags; d++) {
        // 2 s of pointer moves, one per displayed frame, across a tenth of the clip, from somewhere new
        const from = Math.floor(rand() * frames * 0.9);
        const span = Math.floor(frames / 10);
        const start = performance.now();
        const lag: number[] = [];
        const before = shown.length;
        let target = from;
        while (performance.now() - start < 2000) {
          target = from + Math.round((span * (performance.now() - start)) / 2000);
          go(target / fps);
          await new Promise((r) => requestAnimationFrame(r));
          const n = now();
          lag.push(n === undefined ? span : Math.abs(target - n));
        }
        const up = performance.now();
        const updates = shown.length - before;
        await until(target);
        lag.sort((a, b) => a - b);
        dragged.push({
          perSecond: updates / ((up - start) / 1000),
          lagMedian: lag[lag.length >> 1],
          lagP95: lag[Math.floor(lag.length * 0.95)],
          settleMs: performance.now() - up,
        });
      }
      return { jumps, dragged };
    },
    { secs, fps, seeks: Number(arg('seeks', '20')), drags: Number(arg('drags', '3')), via: arg('via', 'scrub') },
  );
  await s.close();
  const q = (xs: number[], p: number) => +[...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * p))].toFixed(0);
  const out = {
    clip: { minutes: +(secs / 60).toFixed(1), size: [w, h], fps },
    via: arg('via', 'scrub'),
    openMs: Math.round(opened),
    jumpMs: { first: Math.round(r.jumps[0]), median: q(r.jumps, 0.5), p90: q(r.jumps, 0.9), max: q(r.jumps, 1) },
    drag: {
      perSecond: +median(r.dragged.map((x) => x.perSecond)).toFixed(1),
      lagMedian: median(r.dragged.map((x) => x.lagMedian)),
      lagP95: median(r.dragged.map((x) => x.lagP95)),
      settleMs: Math.round(median(r.dragged.map((x) => x.settleMs))),
    },
    stillsMB: Math.round(
      Number(
        execFileSync('du', ['-sm', path.join(dir, 'out')])
          .toString()
          .split('\t')[0],
      ),
    ),
  };
  console.log(JSON.stringify(out, null, 2));
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'seek.json'), JSON.stringify(out));
  fs.rmSync(dir, { recursive: true, force: true });
}

async function memory() {
  const comps = Number(arg('comps', '6'));
  const rounds = Number(arg('rounds', '4'));
  const dir = footageProject(comps, 4, 1280, 720, 30);
  const s = await stagePage(dir, '', 1280, 720);
  const cdp = await s.page.context().newCDPSession(s.page);
  const out: { round: number; treeMB: number; heapMB: number; nodes: number }[] = [];
  for (let r = 0; r <= rounds; r++) {
    if (r)
      for (let c = 0; c < comps; c++) {
        await s.load(`d${c}`);
        await s.page.evaluate(
          () =>
            new Promise<void>((done) => {
              window.MOGA.play(0.5);
              setTimeout(() => (window.MOGA.pause(), done()), 1500);
            }),
        );
      }
    // what is let go after a pause has been let go, and the garbage is collected
    await s.page.waitForTimeout(2500);
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('Performance.enable');
    const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
    out.push({ round: r, treeMB: treeMB(process.pid), heapMB: Math.round((m.JSHeapUsedSize ?? 0) / 1048576), nodes: m.Nodes ?? 0 });
    console.log(`round ${r}: node and browser ${out.at(-1)!.treeMB} MB, JS heap ${out.at(-1)!.heapMB} MB, DOM nodes ${out.at(-1)!.nodes}`);
  }
  await s.close();
  const climb = out.at(-1)!.treeMB - out[1].treeMB;
  console.log(`after the first round, ${climb >= 0 ? '+' : ''}${climb} MB over ${rounds - 1} more rounds of ${comps} compositions`);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'memory.json'), JSON.stringify({ comps, rounds, out, climbMB: climb }));
  fs.rmSync(dir, { recursive: true, force: true });
}

if (what === '_render') {
  console.log(JSON.stringify(await oneRender(arg('comp', 'teaser'))));
  process.exit(0);
} else if (what === 'render') await render();
else if (what === 'play') await play();
else if (what === 'memory') await memory();
else if (what === 'seek') await seek();
else {
  console.error('node scripts/diag.ts render | play | memory | seek   (see the top of the file)');
  process.exit(2);
}
