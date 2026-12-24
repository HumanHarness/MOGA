// What code layers cost (ADR 0010), measured on a fresh copy of examples/code, one scene per way of driving a page:
// orbit (three.js, seek), particles (canvas rAF loop, clock), dots (CSS animations, adapter).
//   node scripts/bench-code.ts      prints a table and writes out/bench/code.json
// For each scene, on the stage page (the preview's page) at the preview's size:
//   load      ms from loading the composition to the scene's first frame drawn (the page boots: three.js, WebGL)
//   play      ms per frame stepping forward one frame at a time, as playback does (p50, p95)
//   seek      ms to show a random frame of the scene (p50, p95): a clock page steps there from where it is, or from 0
//   back      ms to show a frame 2 s earlier than the one shown: a clock page reloads and steps again
// and with the renderer, as `render --scene` does (cold, nothing cached): seconds and frames per second on 1 and
// 3 workers, and the whole composition (the export) on 3.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';

process.env.MOGA_JSON_STAGE ??= '1'; // it measures the JSON stage

const REPO = path.resolve(import.meta.dirname, '..');
const fresh = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-code-'));
  fs.cpSync(path.join(REPO, 'examples/code'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
  return dir;
};
const ctx = createContext(fresh());
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);
const c = ctx.project.compiled({ composition: 'code' });
const fps = c.meta.fps;
const SCENES = [
  { id: 'orbit', drive: 'seek' },
  { id: 'particles', drive: 'clock' },
  { id: 'dots', drive: 'adapter' },
];
const q = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1);
};
const results: Record<string, number> = {};

// ---- the stage page
const server = await listen(createStageHandler(ctx.project), 0);
const port = (server.address() as { port: number }).port;
const browser = await chromium.launch();
try {
  for (const s of SCENES) {
    const sc = c.groups.find((x) => x.id === s.id)!;
    const first = Math.round(sc.start * fps) + 1,
      last = Math.round(sc.end * fps) - 1;
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    await page.goto(`http://127.0.0.1:${port}/runtime/stage.html`);
    const t0 = Date.now();
    await page.evaluate(async (n) => {
      (window as any).TOTAL = undefined;
      postMessage(JSON.stringify({ type: 'load', composition: 'code' }), '*');
      while (typeof (window as any).TOTAL !== 'number') await new Promise((r) => setTimeout(r, 5));
      await window.renderFrameIndex(n);
    }, first);
    results[`${s.id}.load.ms`] = Date.now() - t0;
    const timed = (frames: number[]) =>
      page.evaluate(async (fs) => {
        const out: number[] = [];
        for (const f of fs) {
          const t = performance.now();
          await window.renderFrameIndex(f);
          await new Promise((r) => requestAnimationFrame(() => r(null)));
          out.push(performance.now() - t);
        }
        return out;
      }, frames);
    const forward = Array.from({ length: Math.min(90, last - first) }, (_, k) => first + 1 + k);
    const play = await timed(forward);
    results[`${s.id}.play.p50ms`] = q(play, 0.5);
    results[`${s.id}.play.p95ms`] = q(play, 0.95);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * (last - first) + first;
    const seek = await timed(Array.from({ length: 30 }, () => Math.round(rnd())));
    results[`${s.id}.seek.p50ms`] = q(seek, 0.5);
    results[`${s.id}.seek.p95ms`] = q(seek, 0.95);
    // two seconds back from near the end, a few times
    const back: number[] = [];
    for (let k = 0; k < 5; k++) {
      await timed([last - k]);
      back.push(...(await timed([last - k - 2 * fps])));
    }
    results[`${s.id}.back.p50ms`] = q(back, 0.5);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}

// ---- the renderer (cold: the frame cache is emptied before each)
for (const s of SCENES)
  for (const workers of [1, 3]) {
    await run('clean', {});
    const t0 = Date.now();
    const r = await run('render', { composition: 'code', element: s.id, workers, out: `out/bench-${s.id}-${workers}.mp4` });
    const sec = (Date.now() - t0) / 1000;
    results[`${s.id}.render.w${workers}.seconds`] = +sec.toFixed(2);
    results[`${s.id}.render.w${workers}.fps`] = +(r.frames / sec).toFixed(1);
  }
await run('clean', {});
{
  const t0 = Date.now();
  const r = await run('render', { composition: 'code', workers: 3, out: 'out/bench-all.mp4' });
  const sec = (Date.now() - t0) / 1000;
  results['export.w3.seconds'] = +sec.toFixed(2);
  results['export.w3.fps'] = +(r.frames / sec).toFixed(1);
}
await ctx.renderer.close();

fs.mkdirSync(path.join(REPO, 'out/bench'), { recursive: true });
fs.writeFileSync(path.join(REPO, 'out/bench/code.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
const rows = SCENES.map((s) => {
  const v = (k: string) => results[`${s.id}.${k}`];
  return {
    scene: `${s.id} (${s.drive})`,
    'load ms': v('load.ms'),
    'play p50/p95 ms': `${v('play.p50ms')} / ${v('play.p95ms')}`,
    'seek p50/p95 ms': `${v('seek.p50ms')} / ${v('seek.p95ms')}`,
    'back 2 s ms': v('back.p50ms'),
    'render 1w fps': v('render.w1.fps'),
    'render 3w fps': v('render.w3.fps'),
  };
});
console.table(rows);
console.log(`export (whole composition, 3 workers): ${results['export.w3.seconds']} s, ${results['export.w3.fps']} fps`);
