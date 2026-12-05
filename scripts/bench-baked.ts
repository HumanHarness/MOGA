// What baked frames do for the preview (docs/decisions/studio.md#baked-frames), before (every frame painted live) and
// after (the stretch baked), on the stage page hosted as the preview hosts it, in Chromium (a desktop's preview) and
// WebKit (an iPad Pro 11's: it paints live either way, so its numbers say only that nothing got worse):
//   node scripts/bench-baked.ts [--quick]     prints a table and writes out/bench/baked.json
// On the sample's main film (moga-promo, its camera push at 10–13 s, the heaviest stretch) and a stress film made here
// (nested compositions, code layers, sixty moving elements, a video clip and music):
//   open        ms from the load message to the stage's answer (its first frame painted)
//   scrub       a drag across the stretch at 60 Hz: ms from each frame asked for to the next animation frame after
//               it (p50, p95), and the share of the frames asked for that were painted before the next ask came
//   replay      playing the stretch: frames shown a second (and the composition's), the longest gap between two (ms)
//   heap        the stage's JS heap after the scrub (MB; Chromium only)
//   store       the baked stretch's bytes on disk (MB)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, webkit, devices, type Browser, type Page } from 'playwright';
import { createContext } from '../ops/context.ts';
import { listen } from '../ops/stage-server.ts';
import { createHandler } from '../server/http.ts';
import { bakerOf } from '../ops/bake.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const QUICK = process.argv.includes('--quick');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-baked-'));
fs.cpSync(path.join(REPO, 'examples/sample'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
fs.cpSync(path.join(REPO, 'examples/code/media'), path.join(dir, 'media'), { recursive: true, force: false });
writeStress(dir);
const ctx = createContext(dir);
const baker = bakerOf(ctx.project, ctx.renderer);
const server = await listen(createHandler(ctx.project, { ctx }), 0);
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

const FILMS = [
  { composition: 'moga-promo', from: 10, to: 13 },
  { composition: 'stress', from: 0, to: QUICK ? 3 : 6 },
].filter((f) => !process.env.FILMS || process.env.FILMS.split(',').includes(f.composition));
const ENGINES = [
  { name: 'chromium', launch: () => chromium.launch(), ctx: { viewport: { width: 1440, height: 900 } }, width: 960 },
  { name: 'webkit-ipad', launch: () => webkit.launch(), ctx: { ...devices['iPad Pro 11'] }, width: 760 },
].filter((e) => !process.env.ENGINES || process.env.ENGINES.split(',').includes(e.name));

const q = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : NaN;
};
type W = { answers: { type: string; t?: number }[]; send(m: object): void };

/** A page holding the stage in a frame `width` CSS pixels wide, as the preview holds it; `live` stops it showing baked
 * frames (runtime/host.ts MOGA_BAKING), for the numbers before. */
async function preview(b: Browser, opts: object, width: number, live: boolean): Promise<Page> {
  const page = await (await b.newContext(opts)).newPage();
  await page.goto(`${base}/host`);
  await page.evaluate(
    ([width, live]) => {
      const w = window as unknown as W;
      w.answers = [];
      const f = document.createElement('iframe');
      f.style.cssText = `width:${width}px;height:${Math.ceil(((width as number) * 9) / 16)}px;border:0;display:block`;
      f.src = '/runtime/stage.html';
      f.onload = () => live && ((f.contentWindow as unknown as { MOGA_BAKING: boolean }).MOGA_BAKING = true);
      addEventListener('message', (e) => e.source === f.contentWindow && w.answers.push(JSON.parse(e.data)));
      w.send = (m) => f.contentWindow!.postMessage(JSON.stringify(m), '*');
      document.body.style.margin = '0';
      document.body.appendChild(f);
    },
    [width, live] as const,
  );
  await page.waitForFunction(() => (window as unknown as W).answers.some((m) => m.type === 'hello'));
  return page;
}
const stageOf = (p: Page) => p.frames().find((f) => /stage\.html/.test(f.url()))!;

/** Each number's median over RUNS runs (on a shared machine one run says little). */
const RUNS = QUICK ? 1 : 3;
async function measureN(b: Browser, e: (typeof ENGINES)[number], film: (typeof FILMS)[number], live: boolean) {
  const runs: Record<string, number>[] = [];
  for (let i = 0; i < RUNS; i++) runs.push(await measure(b, e, film, live));
  return Object.fromEntries(
    Object.keys(runs[0]).map((k) => [
      k,
      q(
        runs.map((r) => r[k]),
        0.5,
      ),
    ]),
  );
}
async function measure(b: Browser, e: (typeof ENGINES)[number], film: (typeof FILMS)[number], live: boolean) {
  const p = await preview(b, e.ctx, e.width, live);
  const out: Record<string, number> = {};
  // open
  const t0 = Date.now();
  await p.evaluate((c) => (window as unknown as W).send({ type: 'load', composition: c, seq: 1 }), film.composition);
  await p.waitForFunction(() => (window as unknown as W).answers.some((m) => m.type === 'loaded'), null, { timeout: 120_000 });
  out.open_ms = Date.now() - t0;
  // the baked list, and a frame shown so its neighbours decode
  await p.waitForTimeout(1500);
  const fps = await stageOf(p).evaluate(() => window.MOGA.compiled.meta.fps);
  // scrub: inside the stage, as the host's frame messages arrive (a drag at 60 Hz), twice: the second pass is the one
  // a person makes going back over what they just looked at
  const scrub = await stageOf(p).evaluate(
    async ([from, to, fps]) => {
      const lat: number[] = [];
      let painted = 0,
        asked = 0;
      for (let pass = 0; pass < 2; pass++)
        for (let n = Math.round(from * fps); n < Math.round(to * fps); n += 2) {
          const t0 = performance.now();
          window.postMessage(JSON.stringify({ type: 'frame', t: n / fps }), '*');
          asked++;
          // on screen: the stage painted it, or its baked picture landed (runtime/baked.ts); the next animation frame
          // after that shows it
          const stats = () => (window as unknown as { mogaBakedStats: () => { screen: { n: number } } }).mogaBakedStats().screen;
          const raf = () => new Promise<number>((r) => requestAnimationFrame(() => r(performance.now())));
          let shown = await raf();
          while (stats().n !== n && shown - t0 < 1000) shown = await raf();
          shown = await raf();
          const dt = shown - t0;
          if (pass === 1) lat.push(dt);
          const wait = 1000 / 60 - (performance.now() - t0);
          if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        }
      // a drag that does not wait: a frame asked for every 16.7 ms, and which of them ever reached the screen
      const seen = new Set<number>();
      const screenOf = () => (window as unknown as { mogaBakedStats: () => { screen: { n: number } } }).mogaBakedStats().screen;
      let watching = true;
      const watch = () => {
        seen.add(screenOf().n);
        if (watching) requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
      const first = Math.round(from * fps),
        last = Math.round(to * fps);
      const t0 = performance.now();
      for (let n = first; n < last; n += 2) {
        window.postMessage(JSON.stringify({ type: 'frame', t: n / fps }), '*');
        asked++;
        const until = t0 + ((n - first) / 2 + 1) * (1000 / 60);
        while (performance.now() < until) await new Promise((r) => setTimeout(r, 1));
      }
      await new Promise((r) => setTimeout(r, 300));
      watching = false;
      for (let n = first; n < last; n += 2) if (seen.has(n)) painted++;
      asked = Math.ceil((last - first) / 2);
      const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? NaN;
      const stats = (window as unknown as { mogaBakedStats?: () => object }).mogaBakedStats?.();
      return { lat, share: painted / asked, heap, stats };
    },
    [film.from, film.to, fps] as const,
  );
  out.scrub_p50_ms = q(scrub.lat, 0.5);
  out.scrub_p95_ms = q(scrub.lat, 0.95);
  out.scrub_painted_share = +scrub.share.toFixed(2);
  out.heap_mb = +(scrub.heap / 2 ** 20).toFixed(1);
  if (process.env.BENCH_DEBUG) console.log(JSON.stringify(scrub.stats));
  // replay: the stretch played on the stage's own clock
  const n0 = await p.evaluate(() => (window as unknown as W).answers.length);
  await p.evaluate((t) => (window as unknown as W).send({ type: 'play', t }), film.from);
  // from its first frame (playing opens the clips' decoders first), for the stretch's length
  // (a stage that never starts playing, as happens to headless pages now and then, is counted as no frames)
  await p.waitForFunction((n0) => (window as unknown as W).answers.slice(n0).some((m) => m.type === 'time'), n0, { timeout: 15_000 }).catch(() => {});
  await p.waitForTimeout((film.to - film.from) * 1000);
  const times = await p.evaluate(
    (n0) =>
      (window as unknown as W & { stamps?: number[] }).answers
        .slice(n0)
        .filter((m) => m.type === 'time')
        .map((m) => m.t!),
    n0,
  );
  await p.evaluate(() => (window as unknown as W).send({ type: 'pause' }));
  const span = Math.max(1e-3, (times.at(-1) ?? 0) - (times[0] ?? 0));
  out.replay_fps = +(new Set(times.map((t) => Math.round(t * fps))).size / Math.max(span, (film.to - film.from) * 0.5)).toFixed(1);
  out.film_fps = fps;
  let gap = 0;
  for (let i = 1; i < times.length; i++) gap = Math.max(gap, (times[i] - times[i - 1]) * 1000);
  out.replay_longest_gap_ms = Math.round(gap);
  await p.close();
  return out;
}

const results: Record<string, Record<string, number>> = {};
try {
  for (const e of ENGINES) {
    const b = await e.launch();
    try {
      for (const film of FILMS) {
        const before = await measureN(b, e, film, true);
        // after: the stretch baked for this view, in this browser's own build (none for WebKit: it paints live)
        const dpr = 'deviceScaleFactor' in e.ctx ? (e.ctx.deviceScaleFactor ?? 1) : 1;
        const brands = await brandsIn(b);
        const fps = ctx.project.compiled({ composition: film.composition }).meta.fps;
        const t0 = Date.now();
        const r = await baker.bake(
          { composition: film.composition },
          { from: film.from * fps, to: film.to * fps, view: { width: e.width, dpr, browser: brands }, max: 100000 },
        );
        const bakeMs = Date.now() - t0;
        const after = await measureN(b, e, film, false);
        const store = fs.existsSync(baker.dir()) ? fs.readdirSync(baker.dir()).reduce((s, f) => s + fs.statSync(path.join(baker.dir(), f)).size, 0) : 0;
        after.store_mb = +(store / 2 ** 20).toFixed(1);
        after.baked_frames = r.baked;
        after.bake_ms_per_frame = r.baked ? Math.round(bakeMs / r.baked) : 0;
        results[`${e.name} ${film.composition} before`] = before;
        results[`${e.name} ${film.composition} after`] = after;
        fs.rmSync(baker.dir(), { recursive: true, force: true });
        console.log(e.name, film.composition, '\n  before', JSON.stringify(before), '\n  after ', JSON.stringify(after));
      }
    } finally {
      await b.close();
    }
  }
} finally {
  baker.drop();
  await ctx.renderer.close();
  server.close();
}
fs.mkdirSync(path.join(REPO, 'out/bench'), { recursive: true });
fs.writeFileSync(path.join(REPO, 'out/bench/baked.json'), JSON.stringify(results, null, 2));
process.exit(0);

/** The brands and full versions a browser's pages report (as runtime/baked.ts reads them); '' for WebKit. */
async function brandsIn(b: Browser): Promise<string> {
  const p = await b.newPage();
  await p.goto(`${base}/runtime/stage.html`);
  const s = await p.evaluate(async () => {
    const ua = (navigator as { userAgentData?: { getHighEntropyValues(h: string[]): Promise<{ fullVersionList?: { brand: string; version: string }[] }> } })
      .userAgentData;
    const list = ua ? ((await ua.getHighEntropyValues(['fullVersionList'])).fullVersionList ?? []) : [];
    return list
      .filter((x) => !/not.?a.?brand/i.test(x.brand))
      .map((x) => `${x.brand}/${x.version}`)
      .sort()
      .join(',');
  });
  await p.close();
  return s || 'WebKit';
}

/** The stress film: four nested compositions tiled, six canvas code layers, sixty elements moving the whole time, a
 * video clip from 4 to 5.5 s and music: what makes live drawing stutter. */
function writeStress(dir: string) {
  const nested = ['el-panel-chat', 'el-panel-circle', 'el-panel-review', 'el-ch2'].map((name, i) => ({
    id: `n${i}`,
    type: 'composition',
    props: { composition: name, x: 480 + (i % 2) * 960, y: 270 + Math.floor(i / 2) * 540, w: 960, h: 540, loop: true },
  }));
  const code = Array.from({ length: 6 }, (_, i) => ({
    id: `code${i}`,
    type: 'code',
    props: {
      x: 200 + i * 300,
      y: 900,
      w: 280,
      h: 280,
      html: `<canvas id="c" width="280" height="280"></canvas><script>const g=document.getElementById('c').getContext('2d');window.seek=(t)=>{g.clearRect(0,0,280,280);for(let k=0;k<400;k++){const a=k*0.13+t*(1+${i}*0.2);g.fillStyle='hsl('+((k*7+${i}*40)%360)+',70%,55%)';g.beginPath();g.arc(140+Math.cos(a)*(k%120),140+Math.sin(a*1.3)*(k%120),3,0,7);g.fill();}};</script>`,
    },
  }));
  const movers = Array.from({ length: 60 }, (_, i) => ({
    id: `m${i}`,
    type: i % 3 ? 'rect' : 'text',
    props:
      i % 3
        ? { x: 100 + ((i * 29) % 1700), y: 80 + ((i * 53) % 900), w: 60, h: 60, fill: '{md.sys.color.primary}', radius: 12, opacity: 0.8 }
        : { text: `Item ${i}`, x: 100 + ((i * 29) % 1700), y: 80 + ((i * 53) % 900), fontSize: 32, color: '{md.sys.color.on-surface}' },
    anim: [
      { prop: 'rotate', at: 0, dur: 12, to: 360 * (i % 2 ? 1 : -1), ease: 'linear' },
      { prop: 'y', at: 0, dur: 6, to: 80 + ((i * 53 + 300) % 900), ease: 'linear' },
    ],
  }));
  const doc = {
    version: 2,
    meta: { title: 'stress', width: 1920, height: 1080, fps: 30, theme: 'light', background: '{md.sys.color.surface}' },
    elements: [
      ...nested,
      ...code,
      ...movers,
      { id: 'clip', type: 'video', start: 4, end: 5.5, props: { src: '/media/studio-take.webm', x: 1500, y: 200, w: 640, h: 360 } },
      { id: 'music', type: 'audio', props: { src: '/media/music.mp3', volume: 0.5 } },
    ],
  };
  fs.writeFileSync(path.join(dir, 'compositions/stress.json'), JSON.stringify(doc));
}
