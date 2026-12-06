// What baking does for playing (runtime/baked.ts, ops/registry/bake.ts): a stretch of a film played on the stage page
// as the preview hosts it, live (nothing baked), then baked (each second a video), in Chromium (a desktop's preview) and
// Playwright's WebKit at an iPad Pro 11's size. Per run: frames the page drew a second, the longest gap between two
// (ms), and how many of them showed a baked picture; then how long baking took and what it keeps on disk.
//   node scripts/bench-baked.ts [--example sample] [--composition moga-promo] [--from 42] [--to 48] [--out out/bench-baked.json]
// stage.html?decode=any lets a software decoder play the videos, as on machines without a hardware one (this cloud).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { chromium, webkit, devices, type Browser } from 'playwright';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1]! : d;
};
const example = arg('--example', 'sample');
const composition = arg('--composition', 'moga-promo');
const FROM = Number(arg('--from', '42'));
const TO = Number(arg('--to', '48'));
const out = path.resolve(REPO, arg('--out', 'out/bench-baked.json'));

const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-baked-'));
fs.cpSync(path.join(REPO, 'examples', example), copy, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const srv = await listen(createStageHandler(createContext(copy).project), 0);
const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/runtime/stage.html?decode=any`;

type Run = { browser: string; mode: string; fps: number; longestGapMs: number; bakedShare: number };
async function play(name: string, b: Browser, opts: object, mode: string): Promise<Run> {
  const ctx = await b.newContext(opts);
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    const w = window as any;
    w.answers = [];
    w.nsh = { postMessage: (s: string) => w.answers.push(JSON.parse(s)) };
  });
  await page.goto(url);
  await page.waitForFunction(() => (window as any).answers.some((a: any) => a.type === 'hello'));
  await page.evaluate((c) => postMessage(JSON.stringify({ type: 'load', composition: c, seq: 1 }), '*'), composition);
  await page.waitForFunction(() => (window as any).answers.some((a: any) => a.type === 'loaded' || a.type === 'error'), null, { timeout: 120000 });
  // paused at FROM a moment (the baked player opens the second there), then playing; counting animation frames and
  // those that show a baked picture
  await page.evaluate((t) => postMessage(JSON.stringify({ type: 'frame', t }), '*'), FROM);
  await page.waitForTimeout(1500);
  await page.evaluate((t) => {
    const w = window as any;
    w.ticks = [];
    w.baked = 0;
    const tick = (now: number) => {
      w.ticks.push(now);
      const c = document.querySelector<HTMLCanvasElement>('canvas.baked');
      if (c && c.style.display !== 'none') w.baked++;
      if (w.ticks.length < 100000) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    postMessage(JSON.stringify({ type: 'play', t }), '*');
  }, FROM);
  await page.waitForTimeout((TO - FROM) * 1000);
  const r = await page.evaluate(() => {
    const w = window as any;
    const t: number[] = w.ticks;
    let gap = 0;
    for (let i = 1; i < t.length; i++) gap = Math.max(gap, t[i]! - t[i - 1]!);
    return { frames: t.length, seconds: (t.at(-1)! - t[0]!) / 1000, gap, baked: w.baked };
  });
  await ctx.close();
  return { browser: name, mode, fps: +(r.frames / r.seconds).toFixed(1), longestGapMs: Math.round(r.gap), bakedShare: +(r.baked / r.frames).toFixed(2) };
}

const runs: Run[] = [];
const browsers = [
  ['chromium', chromium, { viewport: { width: 1280, height: 720 } }],
  ['webkit-ipad', webkit, devices['iPad Pro 11']],
] as const;
for (const mode of ['live', 'baked']) {
  if (mode === 'baked') {
    const t0 = Date.now();
    const seconds = JSON.stringify(Array.from({ length: Math.ceil(TO - FROM) + 1 }, (_, k) => Math.floor(FROM) + k));
    const r = JSON.parse(
      execFileSync('node', [path.join(REPO, 'cli/moga.ts'), 'bake', composition, '--seconds', seconds, '--json'], { cwd: copy, encoding: 'utf8' }),
    );
    const dir = path.join(copy, 'out/baked');
    const mb = fs.readdirSync(dir).reduce((a, f) => a + fs.statSync(path.join(dir, f)).size, 0) / 1048576;
    console.log(`baked ${r.baked} seconds in ${((Date.now() - t0) / 1000).toFixed(1)} s, ${mb.toFixed(1)} MB`);
  }
  for (const [name, type, opts] of browsers) {
    const b = await type.launch();
    try {
      const r = await play(name, b, opts, mode);
      runs.push(r);
      console.log(
        `${name.padEnd(12)} ${mode.padEnd(6)} ${String(r.fps).padStart(5)} fps  longest gap ${String(r.longestGapMs).padStart(5)} ms  baked ${Math.round(r.bakedShare * 100)}%`,
      );
    } finally {
      await b.close();
    }
  }
}
srv.close();
fs.rmSync(copy, { recursive: true, force: true });
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ example, composition, from: FROM, to: TO, runs }, null, 2));
