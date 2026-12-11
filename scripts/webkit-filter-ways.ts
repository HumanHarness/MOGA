// Ways to draw a whole-frame layer with a filter so WebKit keeps its detail when the stage is shown larger or smaller
// than the film (scripts/webkit-filter-sharpness.ts measures the problem). For each browser and stage scale, each way's
// detail (mean squared step between neighbouring pixels) as a share of the same layer drawn with no filter, how far its
// picture is from that one (mean absolute difference, 0–255: a way that moves or rewraps the layer shows here), and the
// frames a second while it moves.
//   node scripts/webkit-filter-ways.ts [--scales 0.75,1,1.33,1.6] [--out out/webkit-filter-ways.json]
// WEBKIT_ONLY=1 skips Chromium; CHROMIUM: a Chromium of another Playwright version than this repo's.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import { chromium, webkit, type Browser } from 'playwright';

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1]! : d;
};
const SCALES = arg('--scales', '0.75,1,1.33,1.6').split(',').map(Number);
const out = path.resolve(REPO, arg('--out', 'out/webkit-filter-ways.json'));
const shots = out.replace(/\.json$/, '');
fs.mkdirSync(shots, { recursive: true });

const lumOf = (png: Buffer) => {
  const { width, height, data } = PNG.sync.read(png);
  const l = new Float64Array(width * height);
  for (let i = 0; i < l.length; i++) l[i] = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
  return { width, height, l };
};
function detail(png: Buffer) {
  const { width, height, l } = lumOf(png);
  let s = 0;
  for (let y = 1; y < height; y++)
    for (let x = 1; x < width; x++) s += (l[y * width + x]! - l[(y - 1) * width + x]!) ** 2 + (l[y * width + x]! - l[y * width + x - 1]!) ** 2;
  return s / ((width - 1) * (height - 1));
}
function apart(a: Buffer, b: Buffer) {
  const A = lumOf(a).l,
    B = lumOf(b).l;
  let s = 0;
  for (let i = 0; i < A.length; i++) s += Math.abs(A[i]! - B[i]!);
  return s / A.length;
}

const PAGE = `<!doctype html><style>
html,body{margin:0;overflow:hidden;background:#fff}
#stage{position:absolute;left:0;top:0;width:1920px;height:1080px;transform-origin:0 0;overflow:hidden}
.layer{position:absolute;left:0;top:0;width:1920px;height:1080px;will-change:transform,opacity;background:#f4f2fa}
.txt{font:28px sans-serif;line-height:34px;padding:20px;color:#000;white-space:pre}
</style>
<svg width="0" height="0" style="position:absolute"><filter id="f" color-interpolation-filters="sRGB" x="-1%" y="-1%" width="102%" height="102%">
<feOffset id="o" in="SourceGraphic" result="t0"/><feComposite operator="arithmetic" in="t0" in2="t0" k2="1" k3="0" result="a0"/><feGaussianBlur id="g" stdDeviation="0 0"/></filter></svg>
<div id="stage"><div class="layer" id="L"><div class="txt" id="T"></div></div></div>
<script>
T.textContent = Array.from({ length: 30 }, () => 'The quick brown fox jumps over the lazy dog 0123456789 '.repeat(4)).join('\\n');
// the layer as the stage places it: moved, turned a little and scaled about its centre
const A = 'translate(30px,20px) rotate(-0.4deg) scale(1.1)';
window.draw = ({ scale, filter, sd, zoom }) => {
  document.getElementById('stage').style.transform = 'scale(' + scale + ')';
  const L = document.getElementById('L');
  // zoom: lay the layer out k times larger (WebKit draws its filter at layout size × dpr) and scale it back by 1/k,
  // with the filter's lengths k times longer (WebKit does not zoom them)
  const k = zoom ? Math.min(scale * 1.1, zoom) : 1;
  const sds = (sd || '0 0').split(' ').map(Number);
  document.getElementById('g').setAttribute('stdDeviation', sds.map((v) => v * k).join(' '));
  L.style.zoom = k === 1 ? '' : String(k);
  L.style.transformOrigin = k === 1 ? '' : '0 0';
  L.style.transform = k === 1 ? A : 'scale(' + 1 / k + ') translate(960px,540px) ' + A + ' translate(-960px,-540px)';
  L.style.filter = filter || '';
  return k;
};
</script>`;

// zoom's cap: the most a layer is enlarged before its filter would draw past the size WebKit allows (it gave a blank
// layer past about 4096 px a side in Playwright's Linux WebKit; a Mac may allow more)
const WAYS: Record<string, { filter?: string; sd?: string; zoom?: number }> = {
  none: {},
  'svg identity': { filter: 'url(#f)' },
  'svg identity, zoom': { filter: 'url(#f)', zoom: 8 },
  'svg identity, zoom ≤4096': { filter: 'url(#f)', zoom: -1 },
  'no filter, zoom': { zoom: 8 },
  'svg 0.5px': { filter: 'url(#f)', sd: '0.5 0.5' },
  'css blur 0.5px': { filter: 'blur(0.5px)' },
  'svg streak 4 0': { filter: 'url(#f)', sd: '4 0' },
  'svg streak 4 0, zoom': { filter: 'url(#f)', sd: '4 0', zoom: 8 },
};

async function run(name: string, b: Browser) {
  const rows = [];
  for (const scale of SCALES) {
    const ctx = await b.newContext({ viewport: { width: Math.round(1920 * scale), height: Math.round(1080 * scale) }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.setContent(PAGE);
    let base: Buffer | null = null,
      baseDetail = 1;
    for (const [way, w] of Object.entries(WAYS)) {
      const zoom = w.zoom === -1 ? 4096 / (1920 * 1.02 * 2) : w.zoom;
      const k = await page.evaluate((o) => (window as any).draw(o), { scale, filter: w.filter, sd: w.sd, zoom });
      await page.waitForTimeout(300);
      const png = await page.screenshot({ clip: { x: 100 * scale, y: 100 * scale, width: 500 * scale, height: 250 * scale } });
      fs.writeFileSync(`${shots}/${name}-${scale}-${way.replace(/[^\w]+/g, '-')}.png`, png);
      if (way === 'none') {
        base = png;
        baseDetail = detail(png);
      }
      const fps = await page.evaluate(
        () =>
          new Promise<number>((done) => {
            const s = document.getElementById('stage')!;
            const t = s.style.transform;
            let n = 0;
            const t0 = performance.now();
            const step = (now: number) => {
              s.style.transform = `${t} translateX(${n % 2}px)`;
              n++;
              if (now - t0 < 1500) requestAnimationFrame(step);
              else {
                s.style.transform = t;
                done((n / (now - t0)) * 1000);
              }
            };
            requestAnimationFrame(step);
          }),
      );
      rows.push({
        browser: name,
        scale,
        way,
        k: +k.toFixed(2),
        detail: +(detail(png) / baseDetail).toFixed(2),
        apart: +apart(png, base!).toFixed(1),
        fps: +fps.toFixed(1),
      });
    }
    await ctx.close();
  }
  return rows;
}

const rows = [];
const browsers: [string, () => Promise<Browser>][] = [['webkit', () => webkit.launch()]];
if (!process.env.WEBKIT_ONLY) browsers.push(['chromium', () => chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})]);
for (const [name, launch] of browsers) {
  const b = await launch();
  rows.push(...(await run(name, b)));
  await b.close();
}
fs.writeFileSync(out, JSON.stringify(rows, null, 2));
console.table(rows);
console.log(`wrote ${path.relative(REPO, out)} and the pictures in ${path.relative(REPO, shots)}/`);
