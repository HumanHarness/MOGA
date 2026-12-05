// The preview on the stage page, measured as a person uses it, for before/after numbers on a change to the preview:
// open (to the stage's answer at the playhead, cold, then again warm), a scrub (a pointer at 120 Hz across 30 s of film in
// 3 s; each animation frame draws the latest position: share painted and latency to the frame shown, p50/p95), playing
// the sample's camera push with motion blur (10.8–12.8 s: frames skipped, stalls, time taken), and the JS heap after
// open and after 30 s of playing (Chromium only: WebKit reports none). Films: examples/sample's moga-promo (94 s), or
// "long", a 1037 s film of it nested 11 times, its push in the sixth copy. WebKit runs as an iPad Pro 11 (Playwright's
// WebKit cannot slow its CPU: --cpu is Chromium only). Compare builds with interleaved runs (a then b, repeated) and
// medians: WebKit's scrub p95 swings from 0.7 s to 3.8 s between runs of the same build.
//   node scripts/bench-stage.ts <chromium|webkit> <cpu> <sample|long> <out.json>   (SCRUB_ONLY=1: open and scrub only)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, webkit, devices } from 'playwright';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';

const [engine, cpuArg, film, out] = process.argv.slice(2);
const cpu = Number(cpuArg);
const REPO = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ab-'));
fs.cpSync(path.join(REPO, 'examples/sample'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const N = 11,
  D = 94.3;
fs.writeFileSync(
  path.join(dir, 'compositions', 'long.json'),
  JSON.stringify({
    version: 2,
    meta: { title: 'long', width: 1920, height: 1080, fps: 60, theme: 'light', duration: N * D, background: '#ffffff' },
    elements: Array.from({ length: N }, (_, i) => ({
      id: `part${i}`,
      type: 'composition',
      start: i * D,
      end: (i + 1) * D,
      props: { composition: 'moga-promo', x: 960, y: 540, w: 1920, h: 1080 },
    })),
  }),
);
const composition = film === 'long' ? 'long' : 'moga-promo';
/** where the film's motion-blur stretch is: the sample's 10.8–12.8 s, in the long film its sixth copy's */
const OFF = film === 'long' ? 5 * D : 0;
const ctx = createContext(dir);
const server = await listen(createStageHandler(ctx.project), 0);
const port = (server.address() as { port: number }).port;
const browser = engine === 'webkit' ? await webkit.launch() : await chromium.launch();
const page = await browser.newPage(engine === 'webkit' ? { ...devices['iPad Pro 11 landscape'] } : { viewport: { width: 1194, height: 834 } });
const cdp = engine === 'chromium' ? await page.context().newCDPSession(page) : null;
if (cdp) await cdp.send('Performance.enable');
const heap = async () =>
  cdp ? Math.round(((await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? 0) / 1048576) : null;
await page.addInitScript(() => {
  const w = window as any;
  w.answers = [];
  w.nsh = { postMessage: (s: string) => w.answers.push([performance.now(), JSON.parse(s)]) };
});
const r: Record<string, number | null> = {};
try {
  await page.goto(`http://127.0.0.1:${port}/runtime/stage.html`);
  await page.waitForFunction(() => (window as any).answers.some((a: any) => a[1].type === 'hello'), null, { timeout: 60000 });
  if (cdp && cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  // 1. open: to the stage's answer (its frame at the playhead drawn), then once more (an edit / tab back: warm)
  const open = (seq: number, at: number) =>
    page.evaluate(
      async ([composition, seq, at]) => {
        const w = window as any;
        const t0 = performance.now();
        postMessage(JSON.stringify({ type: 'frame', t: at }), '*');
        postMessage(JSON.stringify({ type: 'load', composition, seq }), '*');
        for (;;) {
          const a = w.answers.find((a: any) => a[1].seq === seq && (a[1].type === 'loaded' || a[1].type === 'error'));
          if (a) return a[1].type === 'loaded' ? a[0] - t0 : -1;
          await new Promise((r) => setTimeout(r, 2));
        }
      },
      [composition, seq, at] as const,
    );
  r.openColdMs = Math.round(await open(1, OFF + 40));
  r.heapOpenMB = await heap();
  r.openWarmMs = Math.round(await open(2, OFF + 40));
  // 2. scrub: a pointer moving at 120 Hz across 30 s of the film over 3 s; each animation frame draws the latest
  const scrub = await page.evaluate(async (from) => {
    const w = window as any;
    w.MOGA.pause();
    let want: { t: number; at: number } | null = null;
    let requested = 0;
    const lat: number[] = [];
    let painted = 0;
    let done = false;
    const t0 = performance.now();
    const move = setInterval(() => {
      const k = (performance.now() - t0) / 3000;
      if (k >= 1) return void (done = true);
      want = { t: from + k * 30, at: performance.now() };
      requested++;
    }, 1000 / 120);
    await new Promise<void>((end) => {
      const tick = () => {
        if (want) {
          const m = want;
          want = null;
          w.MOGA.scrub(m.t);
          painted++;
          // shown: the next animation frame after the paint
          requestAnimationFrame(() => lat.push(performance.now() - m.at));
        }
        if (done && !want) return end();
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    clearInterval(move);
    await new Promise((r) => setTimeout(r, 100));
    lat.sort((a, b) => a - b);
    return { requested, painted, p50: lat[Math.floor(lat.length / 2)] ?? 0, p95: lat[Math.floor(lat.length * 0.95)] ?? 0 };
  }, OFF + 20);
  r.scrubRequested = scrub.requested;
  r.scrubPainted = scrub.painted;
  r.scrubPaintedPct = Math.round((100 * scrub.painted) / Math.max(1, scrub.requested));
  r.scrubP50Ms = Math.round(scrub.p50);
  r.scrubP95Ms = Math.round(scrub.p95);
  if (process.env.SCRUB_ONLY) throw new Error('scrub only');
  // 3. playback through the motion-blur stretch (10.8–12.8 s of the sample film)
  const play = await page.evaluate(
    async ([a, b]) => {
      const w = window as any;
      const fps = w.MOGA.compiled.meta.fps;
      const ns: number[] = [];
      let stalls = 0,
        stallMs = 0,
        since = 0;
      const t0 = performance.now();
      await new Promise<void>((done) =>
        w.MOGA.play(
          a,
          (t: number | null) => {
            if (t === null || t >= b) {
              w.MOGA.pause();
              return done();
            }
            ns.push(Math.round(t * fps));
          },
          (on: boolean) => {
            if (on) {
              stalls++;
              since = performance.now();
            } else stallMs += performance.now() - since;
          },
        ),
      );
      let skipped = Math.max(0, (ns[0] ?? Math.round(b * fps)) - Math.round(a * fps));
      for (let i = 1; i < ns.length; i++) skipped += Math.max(0, ns[i]! - ns[i - 1]! - 1);
      return { frames: Math.round((b - a) * fps), skipped, stalls, stallMs, took: performance.now() - t0 };
    },
    [OFF + 10.8, OFF + 12.8] as const,
  );
  r.playSkipped = play.skipped;
  r.playStalls = play.stalls;
  r.playStallMs = Math.round(play.stallMs);
  r.playTookMs = Math.round(play.took);
  // 4. memory after 30 s of playback (from 30 s)
  await page.evaluate(async (a) => {
    const w = window as any;
    const t0 = performance.now();
    await new Promise<void>((done) => {
      w.MOGA.play(a, (t: number | null) => {
        // 30 s of the film, or 60 s of waiting for a stage that plays it slower than real time
        if (t === null || t >= a + 30 || performance.now() - t0 > 60000) {
          w.MOGA.pause();
          done();
        }
      });
    });
  }, OFF + 30);
  await new Promise((r) => setTimeout(r, 500));
  r.heapPlay30MB = await heap();
} catch (e) {
  if (!String(e).includes('scrub only')) {
    r.error = 1;
    console.error(String(e).slice(0, 300));
  }
} finally {
  await browser.close();
  server.close();
  await ctx.renderer.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
fs.writeFileSync(out, JSON.stringify(r));
console.log(engine, cpu, film, JSON.stringify(r));
