// Playing the sample's main film through its motion-blur stretches (the camera's shutter at each section change), as
// the preview plays it, on this machine and with the CPU slowed 4× (as an iPad's): frames skipped (a jump over one or
// more), the biggest jump, stalls (playing waiting for a frame, runtime/pace.ts) and how long they took, how long the
// stretch took against its length, and the same again on a second play through it.
//   node scripts/bench-playback.ts [--slow N] [--json out/bench/playback.json]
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
const SLOWS = arg('--slow') ? [Number(arg('--slow'))] : [1, 4];
/** Stretches of examples/sample's moga-promo with motion blur on screen (seconds). */
const STRETCHES: [number, number][] = [
  [5.8, 8.8],
  [10.8, 12.8],
];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-playback-'));
fs.cpSync(path.join(REPO, 'examples/sample'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const ctx = createContext(dir);
const server = await listen(createStageHandler(ctx.project), 0);
const port = (server.address() as { port: number }).port;
const browser = await chromium.launch();

type Run = { frames: number; shown: number; skipped: number; maxJump: number; stalls: number; stallMs: number; took: number; p95ms: number };
const report: Record<string, Run> = {};
try {
  for (const slow of SLOWS) {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    await page.addInitScript(() => {
      const w = window as any;
      w.answers = [];
      w.nsh = { postMessage: (s: string) => w.answers.push([performance.now(), JSON.parse(s)]) };
    });
    await page.goto(`http://127.0.0.1:${port}/runtime/stage.html`);
    await page.waitForFunction(() => (window as any).answers.some((a: [number, { type: string }]) => a[1].type === 'hello'));
    await page.evaluate(async () => {
      const w = window as any;
      postMessage(JSON.stringify({ type: 'load', composition: 'moga-promo', seq: 1 }), '*');
      for (;;) {
        if (w.answers.find((a: [number, { type: string; seq?: number }]) => a[1].seq === 1 && a[1].type === 'loaded')) break;
        await new Promise((r) => setTimeout(r, 5));
      }
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
    for (const [a, b] of STRETCHES)
      for (const pass of [1, 2]) {
        const r: Run = await page.evaluate(
          async ([a, b]) => {
            const w = window as any;
            const fps = w.MOGA.compiled.meta.fps;
            const ns: number[] = [];
            const at: number[] = [];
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
                  at.push(performance.now());
                },
                (on: boolean) => {
                  if (on) {
                    stalls++;
                    since = performance.now();
                  } else stallMs += performance.now() - since;
                },
              ),
            );
            const took = performance.now() - t0;
            let skipped = 0,
              maxJump = 1;
            for (let i = 1; i < ns.length; i++) {
              const d = ns[i]! - ns[i - 1]!;
              if (d > 1) skipped += d - 1;
              maxJump = Math.max(maxJump, d);
            }
            // frames before the first one reported count as skipped too (a late start)
            skipped += Math.max(0, (ns[0] ?? Math.round(b * fps)) - Math.round(a * fps));
            const gaps = at
              .slice(1)
              .map((x, i) => x - at[i]!)
              .sort((x, y) => x - y);
            return {
              frames: Math.round((b - a) * fps),
              shown: ns.length,
              skipped,
              maxJump,
              stalls,
              stallMs: Math.round(stallMs),
              took: Math.round(took),
              p95ms: Math.round(gaps[Math.floor(gaps.length * 0.95)] ?? 0),
            };
          },
          [a, b] as const,
        );
        const key = `cpu×${slow} ${a}–${b}s play ${pass}`;
        report[key] = r;
        console.log(key.padEnd(26), JSON.stringify(r));
      }
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
  await ctx.renderer.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
const json = arg('--json');
if (json) fs.writeFileSync(path.resolve(REPO, json), JSON.stringify(report, null, 2));
