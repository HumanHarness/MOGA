// Whether the preview in WebKit (the Mac's, Safari's) blurs as the export does: draws a composition at the film's size
// and 1x, as a render does, in WebKit and Chromium (which renders), each frame with full and with fast motion blur, and
// compares how much of the frame's detail each blur leaves (full ÷ fast). Fonts differ between the two browsers, so
// pictures are not compared pixel by pixel; the ratio cancels that. Lists the frames where the two differ by more
// than --gap, and keeps both full frames of those in the output folder. --what lens compares the CSS blurs instead
// (a layer's blur, depth of field, typing's blur, a blur transition): each frame (fast motion blur) against the same
// frame with every CSS blur() taken off.
//   node scripts/preview-export-parity.ts [--what motion|lens] [--example sample] [--composition moga-promo] [--step 0.25] [--gap 0.08] [--out out/parity.json]
// CHROMIUM: a Chromium of another Playwright version than this repo's.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { chromium, webkit, type Browser } from 'playwright';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1]! : d;
};
const example = arg('--example', 'sample');
const composition = arg('--composition', 'moga-promo');
const STEP = Number(arg('--step', '0.25'));
const GAP = Number(arg('--gap', '0.08'));
const what = arg('--what', 'motion');
const out = path.resolve(REPO, arg('--out', 'out/parity.json'));
const shots = out.replace(/\.json$/, '');
fs.mkdirSync(shots, { recursive: true });

function detail(png: Buffer) {
  const { width, height, data } = PNG.sync.read(png);
  const L = (i: number) => 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
  let s = 0;
  for (let y = 1; y < height; y++)
    for (let x = 1; x < width; x++) {
      const i = y * width + x;
      s += (L(i) - L(i - width)) ** 2 + (L(i) - L(i - 1)) ** 2;
    }
  return s / (width * height);
}

const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-parity-'));
fs.cpSync(path.join(REPO, 'examples', example), copy, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const project = createContext(copy).project;
const srv = await listen(createStageHandler(project), 0);
const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/runtime/stage.html?decode=any`;
const doc = JSON.parse(fs.readFileSync(path.join(copy, 'compositions', `${composition}.json`), 'utf8'));
const W = doc.meta.width,
  H = doc.meta.height;
const times = Array.from({ length: Math.floor(doc.meta.duration / STEP) }, (_, i) => +(i * STEP).toFixed(3));

// browser → motion → time → detail, and the full frames
const detailOf: Record<string, Record<string, number[]>> = {};
const frames: Record<string, Buffer[]> = {};
async function pass(b: Browser, motion: string, at: number[], wait: number, sharp = false) {
  const page = await (await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })).newPage();
  await page.addInitScript(() => {
    const w = window as any;
    w.answers = [];
    w.nsh = { postMessage: (s: string) => w.answers.push(JSON.parse(s)) };
  });
  await page.goto(`${url}&motion=${motion}`);
  await page.waitForFunction(() => (window as any).answers.some((a: any) => a.type === 'hello'));
  await page.evaluate(([c, m]) => postMessage(JSON.stringify({ type: 'load', composition: c, motion: m, seq: 1 }), '*'), [composition, motion]);
  await page.waitForFunction(() => (window as any).answers.some((a: any) => a.type === 'loaded' || a.type === 'error'), null, { timeout: 120000 });
  const d: number[] = [],
    f: Buffer[] = [];
  for (const t of at) {
    await page.evaluate((t) => postMessage(JSON.stringify({ type: 'frame', t }), '*'), t);
    await page.waitForTimeout(wait);
    if (sharp) {
      await page.evaluate(() => {
        for (const e of document.querySelectorAll<HTMLElement | SVGElement>('[style*="blur("]'))
          e.style.filter = e.style.filter.replace(/blur\([^)]*\)/g, '').trim();
      });
      await page.waitForTimeout(wait);
    }
    const png = await page.screenshot();
    d.push(detail(png));
    f.push(png);
  }
  await page.context().close();
  return { d, f };
}

const browsers: [string, () => Promise<Browser>][] = [
  ['webkit', () => webkit.launch()],
  ['chromium', () => chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})],
];
// a quick pass over every frame, then a slow one (pictures and clips given time to arrive) over those that differ
async function measure(at: number[], wait: number) {
  for (const [name, launch] of browsers) {
    const b = await launch();
    detailOf[name] = {};
    // the frame measured, then the one it is measured against
    for (const [key, motion, sharp] of what === 'lens'
      ? ([
          ['full', 'fast', false],
          ['fast', 'fast', true],
        ] as const)
      : ([
          ['full', 'full', false],
          ['fast', 'fast', false],
        ] as const)) {
      const { d, f } = await pass(b, motion, at, wait, sharp);
      detailOf[name]![key] = d;
      if (key === 'full') frames[name] = f;
    }
    await b.close();
  }
  return at.map((t, i) => {
    const wk = detailOf.webkit!.full![i]! / detailOf.webkit!.fast![i]!,
      ch = detailOf.chromium!.full![i]! / detailOf.chromium!.fast![i]!;
    return { t, i, webkit: +wk.toFixed(2), chromium: +ch.toFixed(2), gap: +(wk - ch).toFixed(2) };
  });
}
const quick = await measure(times, 150);
const blurred = quick.filter((r) => Math.abs(r.webkit - 1) > 0.03 || Math.abs(r.chromium - 1) > 0.03).length;
const suspects = quick.filter((r) => Math.abs(r.gap) > GAP).map((r) => r.t);
const slow = suspects.length ? await measure(suspects, 1500) : [];
const differ = slow.filter((r) => Math.abs(r.gap) > GAP);
for (const r of differ) for (const name of ['webkit', 'chromium']) fs.writeFileSync(`${shots}/${r.t}-${name}.png`, frames[name]![r.i]!);
srv.close();
const result = { composition, frames: times.length, blurred, differ: differ.map((r) => ({ t: r.t, webkit: r.webkit, chromium: r.chromium, gap: r.gap })) };
fs.writeFileSync(out, JSON.stringify(result, null, 2));
console.table(result.differ);
console.log(
  `${times.length} frames, ${blurred} with ${what === 'lens' ? 'a CSS blur' : 'motion blur'}, ${differ.length} where WebKit and Chromium differ by more than ${GAP}`,
);
