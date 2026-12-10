// The Studio's stage, page engine against native engine, on one composition, as the Studio drives it (host messages):
//   throughput  every frame drawn once, one an animation frame, as fast as the browser lets frames out (Chromium:
//               vsync and the frame rate limit off, so a frame's interval is its real cost: script, style, layout,
//               paint and compositing for the page; display list, painter and GPU for the engine)
//   play        the stage plays it on its clock for a few seconds with vsync on: frames shown, frames dropped
//               (frames of the composition never painted), the worst gap
//   node stage-bench.ts <project> <composition> <page|native> <chromium|webkit> [--seconds 6] [--frames N] [--from s]
// Headed (a real GPU and display; HEADLESS=1 for a smoke test). One JSON line.
import { chromium, webkit } from 'playwright';
import { Project } from '../../../ops/project.ts';
import { createStageHandler, listen } from '../../../ops/stage-server.ts';
const [dir, comp, engine, kind] = process.argv.slice(2);
const opt = (k: string, d: number) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? Number(process.argv[i + 1]) : d;
};
const seconds = opt('--seconds', 6);
const project = new Project(dir!);
const c = project.compiled({ composition: comp! });
// --from: where the frames measured start (seconds), for a scene whose heavy part comes late
const F = Math.min(c.frames - 1, Math.round(opt('--from', 0) * c.meta.fps));
const N = Math.min(c.frames - F, opt('--frames', c.frames));
const server = await listen(createStageHandler(project));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const stat = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const mean = a.reduce((x, y) => x + y, 0) / a.length;
  return { mean: +mean.toFixed(2), p95: +s[Math.floor(s.length * 0.95)]!.toFixed(2), max: +s[s.length - 1]!.toFixed(2) };
};
async function run(mode: 'throughput' | 'play') {
  const unbounded = mode === 'throughput' && kind !== 'webkit';
  const b = await (kind === 'webkit' ? webkit : chromium).launch({
    headless: !!process.env.HEADLESS,
    args: kind === 'webkit' ? [] : ['--enable-unsafe-webgpu', ...(unbounded ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [])],
  });
  const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
  const errors: string[] = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(() => {
    const w = window as any;
    w.__replies = [];
    w.nsh = { postMessage: (s: string) => w.__replies.push({ at: performance.now(), m: JSON.parse(s) }) };
  });
  await p.goto(`${base}/runtime/stage.html`);
  await p.waitForFunction(() => (window as any).__replies.some((r: any) => r.m.type === 'hello'), null, { timeout: 60000 });
  const send = (m: object) => p.evaluate((s) => window.postMessage(s, '*'), JSON.stringify(m));
  await send({ type: 'load', composition: comp, engine, seq: 1 });
  await p.waitForFunction(() => (window as any).__replies.some((r: any) => r.m.type === 'loaded' || r.m.type === 'error'), null, { timeout: 180000 });
  const fell = await p.evaluate(() => (window as any).__replies.find((r: any) => r.m.type === 'engine' || r.m.type === 'error')?.m ?? null);
  const fps = c.meta.fps;
  // warm: every frame once (pictures, fonts, clips, the engine's ring)
  await p.evaluate(
    async ([n, f, from]) => {
      for (let i = from; i < from + n; i++) {
        window.MOGA.scrub(i / f);
        await new Promise(requestAnimationFrame);
      }
    },
    [N, fps, F],
  );
  if (mode === 'throughput') {
    const r = await p.evaluate(
      async ([n, f, from]) => {
        const gaps: number[] = [],
          work: number[] = [];
        let prev = await new Promise<number>(requestAnimationFrame);
        for (let i = from; i < from + n; i++) {
          const t0 = performance.now();
          window.MOGA.scrub(i / f);
          // the page's style and layout for it, as a paint needs them
          void document.body.offsetHeight;
          work.push(performance.now() - t0);
          const now = await new Promise<number>(requestAnimationFrame);
          gaps.push(now - prev);
          prev = now;
        }
        return { gaps, work };
      },
      [N, fps, F],
    );
    await b.close();
    return { throughput: { frameMs: stat(r.gaps), fps: +(1000 / stat(r.gaps).mean).toFixed(1), scriptMs: stat(r.work) }, fell, errors };
  }
  // play: the stage's clock, vsync on
  await p.evaluate(() => ((window as any).__replies.length = 0));
  await send({ type: 'play', t: F / fps });
  await p.waitForTimeout(seconds * 1000);
  await send({ type: 'pause' });
  const times: { at: number; t: number }[] = await p.evaluate(() =>
    (window as any).__replies.filter((r: any) => r.m.type === 'time').map((r: any) => ({ at: r.at, t: r.m.t })),
  );
  await b.close();
  const frames = times.map((x) => Math.round(x.t * fps));
  const span = frames.length ? frames[frames.length - 1]! - frames[0]! + 1 : 0;
  const gaps = times.slice(1).map((x, i) => x.at - times[i]!.at);
  return {
    play: {
      shown: frames.length,
      ofFrames: span,
      dropped: span - new Set(frames).size,
      droppedShare: span ? +((span - new Set(frames).size) / span).toFixed(3) : 0,
      fps: gaps.length ? +(1000 / stat(gaps).mean).toFixed(1) : 0,
      worstGapMs: gaps.length ? stat(gaps).max : 0,
      over2Frames: gaps.filter((g) => g > 2000 / fps).length,
    },
    fell,
    errors,
  };
}
const out: Record<string, unknown> = {
  composition: comp,
  fps: c.meta.fps,
  size: `${c.meta.width}x${c.meta.height}`,
  frames: N,
  from: F,
  engine,
  browser: kind,
};
// WebKit's frames are held to the display's: its throughput is capped there, its script time still says the cost
Object.assign(out, await run('throughput'));
const played = await run('play');
out.play = played.play;
(out.errors as string[]).push(...played.errors);
console.log(JSON.stringify(out));
server.close();
