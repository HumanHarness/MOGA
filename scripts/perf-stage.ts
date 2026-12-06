// How much of the stage's drawing changes nothing on screen: plays a composition in the stage page as the Studio's
// preview does (Chromium, no network, a copy of the example) and reads, once a second, the stage's tally
// (runtime/diag.ts): frames painted, elements painted and those painted exactly as the frame before ("still"). Prints
// one row per WINDOW seconds of the film and a total, and writes them as JSON. Same numbers the Studio's probe keeps.
//   node scripts/perf-stage.ts [--example sample] [--composition moga-promo] [--play 60] [--out out/perf-stage.json]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1]! : d;
};
const example = arg('--example', 'sample');
const composition = arg('--composition', 'moga-promo');
const PLAY = Number(arg('--play', '60'));
const WINDOW = 2;
const out = path.resolve(REPO, arg('--out', 'out/perf-stage.json'));

type Tally = { type: 'perf'; t: number; frames: number; painted: number; still: number; layers: number };

const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-perf-stage-'));
fs.cpSync(path.join(REPO, 'examples', example), copy, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const srv = await listen(createStageHandler(createContext(copy).project), 0);
// CHROMIUM: a Chromium of another Playwright version than this repo's
const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  // the host's side of the stage: its answers
  await page.addInitScript(() => {
    const w = window as any;
    w.answers = [];
    w.nsh = { postMessage: (s: string) => w.answers.push(JSON.parse(s)) };
  });
  await page.goto(`http://127.0.0.1:${(srv.address() as { port: number }).port}/runtime/stage.html`);
  await page.waitForFunction(() => (window as any).answers.some((a: any) => a.type === 'hello'));
  await page.evaluate((c) => postMessage(JSON.stringify({ type: 'load', composition: c, seq: 1 }), '*'), composition);
  await page.waitForFunction(() => (window as any).answers.some((a: any) => a.type === 'loaded' || a.type === 'error'), null, { timeout: 120000 });
  const failed = await page.evaluate(() => (window as any).answers.find((a: any) => a.type === 'error'));
  if (failed) throw new Error(`the stage could not load ${composition}: ${failed.message}`);
  await page.evaluate(() => postMessage(JSON.stringify({ type: 'play', t: 0 }), '*'));
  await page.waitForTimeout(PLAY * 1000);
  const tallies: Tally[] = await page.evaluate(() => (window as any).answers.filter((a: any) => a.type === 'perf'));
  if (tallies.length < 2) throw new Error(`the stage sent ${tallies.length} tallies in ${PLAY} s: did it play?`);

  // per WINDOW seconds of the film: the change between the first and last tally in it
  const rows: { from: number; frames: number; painted: number; still: number; stillPct: number; layers: number }[] = [];
  for (let i = 1; i < tallies.length; i++) {
    const a = tallies[i - 1]!,
      b = tallies[i]!;
    const from = Math.floor(a.t / WINDOW) * WINDOW;
    let row = rows.at(-1);
    if (!row || row.from !== from) rows.push((row = { from, frames: 0, painted: 0, still: 0, stillPct: 0, layers: 0 }));
    row.frames += b.frames - a.frames;
    row.painted += b.painted - a.painted;
    row.still += b.still - a.still;
    row.layers = Math.max(row.layers, b.layers);
  }
  for (const r of rows) r.stillPct = r.painted ? Math.round((r.still / r.painted) * 100) : 0;
  const first = tallies[0]!,
    last = tallies.at(-1)!;
  const total = {
    seconds: PLAY,
    filmSeconds: +(last.t - first.t).toFixed(1),
    frames: last.frames - first.frames,
    painted: last.painted - first.painted,
    still: last.still - first.still,
  };
  const stillPct = total.painted ? Math.round((total.still / total.painted) * 100) : 0;
  console.log(`${example}/${composition}, ${PLAY} s played (${total.filmSeconds} s of film), ${total.frames} frames`);
  console.log('window   frames  painted    still  still%  layers');
  for (const r of rows)
    console.log(
      `${String(r.from).padStart(4)} s ${String(r.frames).padStart(8)} ${String(r.painted).padStart(8)} ${String(r.still).padStart(8)} ${String(r.stillPct).padStart(6)}% ${String(r.layers).padStart(7)}`,
    );
  console.log(`total: ${total.painted} elements painted, ${total.still} of them still (${stillPct}%)`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ example, composition, total: { ...total, stillPct }, windows: rows }, null, 2));
  console.log(`written to ${path.relative(REPO, out)}`);
} finally {
  await browser.close();
  srv.close();
  fs.rmSync(copy, { recursive: true, force: true });
}
