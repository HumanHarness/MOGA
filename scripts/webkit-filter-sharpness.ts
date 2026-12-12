// How sharp a layer with an SVG filter (`filter: url(#…)`, the motion streak in runtime/depth.ts streakFilter) stays
// when the stage is shown smaller or larger than the film, in WebKit (the Mac's preview, Safari, an iPad) and Chromium
// (exports). WebKit draws such a filter at the layer's layout size times the device pixel ratio, leaving out every
// transform above it (the stage's fit, the layer's own scale, the camera), and the compositor then scales that picture
// to the screen; Chromium draws it at the size it is shown.
// Per browser and stage scale: the detail across the streak (vertical edges of text, a streak along x must leave them
// alone) of each way to draw the layer, as a share of the same layer with no filter, and the frames a second while the
// layer moves. Then the sample's moga-promo at --times, motion blur full against fast, the same share.
//   node scripts/webkit-filter-sharpness.ts [--scales 0.75,1,1.33] [--times 30,46] [--out out/webkit-filter-sharpness.json]
// WEBKIT_ONLY=1 skips Chromium; CHROMIUM: a Chromium of another Playwright version than this repo's.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
import { chromium, webkit, type Browser, type Page } from 'playwright';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1]! : d;
};
const SCALES = arg('--scales', '0.75,1,1.33').split(',').map(Number);
const TIMES = arg('--times', '30,46').split(',').filter(Boolean).map(Number);
const out = path.resolve(REPO, arg('--out', 'out/webkit-filter-sharpness.json'));
const shots = out.replace(/\.json$/, '');
fs.mkdirSync(shots, { recursive: true });

/** Mean squared step between rows: the detail across a horizontal streak. */
function across(png: Buffer): number {
  const { width, height, data } = PNG.sync.read(png);
  const lum = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    return 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
  };
  let sum = 0;
  for (let y = 1; y < height; y++) for (let x = 0; x < width; x++) sum += (lum(x, y) - lum(x, y - 1)) ** 2;
  return sum / (width * (height - 1));
}

const PAGE = `<!doctype html><style>
html,body{margin:0;overflow:hidden;background:#fff}
#stage{position:absolute;left:0;top:0;width:1920px;height:1080px;transform-origin:0 0;overflow:hidden}
.layer{position:absolute;left:0;top:0;width:1920px;height:1080px;will-change:transform,opacity;background:#f4f2fa}
.txt{font:28px sans-serif;line-height:34px;padding:20px;color:#000;white-space:pre}
</style>
<svg width="0" height="0" style="position:absolute"><filter id="f" color-interpolation-filters="sRGB" x="-1%" y="-1%" width="102%" height="102%">
<feOffset in="SourceGraphic" result="t0"/><feComposite operator="arithmetic" in="t0" in2="t0" k2="1" k3="0" result="a0"/><feGaussianBlur id="g" stdDeviation="0 0"/></filter></svg>
<div id="stage"><div class="layer" id="L"><div class="txt" id="T"></div></div></div>
<script>
T.textContent = Array.from({ length: 30 }, () => 'The quick brown fox jumps over the lazy dog 0123456789 '.repeat(4)).join('\\n');
</script>`;

// the ways to draw a whole-frame layer moving along x
const WAYS: Record<string, { filter: string; sd?: string }> = {
  none: { filter: '' },
  'svg identity': { filter: 'url(#f)', sd: '0 0' },
  'svg streak': { filter: 'url(#f)', sd: '4 0' },
  'css blur': { filter: 'blur(2px)' },
};

async function synthetic(name: string, b: Browser) {
  const rows = [];
  for (const scale of SCALES) {
    const ctx = await b.newContext({
      viewport: {
        width: Math.round(1920 * scale),
        height: Math.round(1080 * scale),
      },
      deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    await page.setContent(PAGE);
    let base = 0;
    for (const [way, w] of Object.entries(WAYS)) {
      await page.evaluate(
        ({ scale, w }) => {
          document.getElementById('stage')!.style.transform = `scale(${scale})`;
          document.getElementById('g')!.setAttribute('stdDeviation', w.sd ?? '0 0');
          const L = document.getElementById('L')!;
          L.style.filter = w.filter;
          L.style.transform = '';
        },
        { scale, w },
      );
      await page.waitForTimeout(300);
      const png = await page.screenshot({
        clip: {
          x: 100 * scale,
          y: 100 * scale,
          width: 500 * scale,
          height: 250 * scale,
        },
      });
      fs.writeFileSync(`${shots}/${name}-${scale}-${way.replace(' ', '-')}.png`, png);
      const detail = across(png);
      if (way === 'none') base = detail;
      // frames a second while the layer moves a pixel each frame (its filter is drawn again each time)
      const fps = await page.evaluate(
        () =>
          new Promise<number>((done) => {
            const L = document.getElementById('L')!;
            let n = 0;
            const t0 = performance.now();
            const step = (now: number) => {
              L.style.transform = `translateX(${n % 2}px)`;
              n++;
              if (now - t0 < 2000) requestAnimationFrame(step);
              else done((n / (now - t0)) * 1000);
            };
            requestAnimationFrame(step);
          }),
      );
      rows.push({
        browser: name,
        scale,
        way,
        acrossShare: +(detail / base).toFixed(2),
        fps: +fps.toFixed(1),
      });
    }
    await ctx.close();
  }
  return rows;
}

const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-webkit-filter-'));
fs.cpSync(path.join(REPO, 'examples', 'sample'), copy, {
  recursive: true,
  filter: (s) => !s.includes(`${path.sep}out`),
});
const srv = await listen(createStageHandler(createContext(copy).project), 0);
const stageUrl = `http://127.0.0.1:${(srv.address() as { port: number }).port}/runtime/stage.html?decode=any`;

async function openStage(b: Browser, scale: number, motion: string): Promise<Page> {
  const ctx = await b.newContext({
    viewport: {
      width: Math.round(1920 * scale),
      height: Math.round(1080 * scale),
    },
    deviceScaleFactor: 2,
  });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    const w = window as any;
    w.answers = [];
    w.nsh = { postMessage: (s: string) => w.answers.push(JSON.parse(s)) };
  });
  await page.goto(`${stageUrl}&motion=${motion}`);
  await page.waitForFunction(() => (window as any).answers.some((a: any) => a.type === 'hello'));
  await page.evaluate(
    (m) =>
      postMessage(
        JSON.stringify({
          type: 'load',
          composition: 'moga-promo',
          motion: m,
          seq: 1,
        }),
        '*',
      ),
    motion,
  );
  await page.waitForFunction(() => (window as any).answers.some((a: any) => a.type === 'loaded' || a.type === 'error'), null, { timeout: 120000 });
  return page;
}

async function sample(name: string, b: Browser) {
  const rows = [];
  for (const scale of SCALES) {
    const detail: Record<string, Record<number, number>> = {};
    for (const motion of ['full', 'fast']) {
      const page = await openStage(b, scale, motion);
      detail[motion] = {};
      for (const t of TIMES) {
        await page.evaluate((t) => postMessage(JSON.stringify({ type: 'frame', t }), '*'), t);
        await page.waitForTimeout(800);
        const png = await page.screenshot();
        fs.writeFileSync(`${shots}/${name}-${scale}-promo-${t}-${motion}.png`, png);
        detail[motion]![t] = across(png);
      }
      await page.context().close();
    }
    for (const t of TIMES)
      rows.push({
        browser: name,
        scale,
        t,
        fullOverFast: +(detail.full![t]! / detail.fast![t]!).toFixed(2),
      });
  }
  return rows;
}

const result: { synthetic: object[]; sample: object[] } = {
  synthetic: [],
  sample: [],
};
const browsers: [string, () => Promise<Browser>][] = [['webkit', () => webkit.launch()]];
if (!process.env.WEBKIT_ONLY) browsers.push(['chromium', () => chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})]);
for (const [name, launch] of browsers) {
  const b = await launch();
  result.synthetic.push(...(await synthetic(name, b)));
  result.sample.push(...(await sample(name, b)));
  await b.close();
}
srv.close();
fs.writeFileSync(out, JSON.stringify(result, null, 2));
console.table(result.synthetic);
console.table(result.sample);
console.log(`wrote ${path.relative(REPO, out)} and the pictures in ${path.relative(REPO, shots)}/`);
