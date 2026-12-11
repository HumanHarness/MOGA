// How much detail an SVG feGaussianBlur of each stdDeviation leaves, at 1x and the film's size (how an export draws),
// in WebKit (the Mac's preview) and Chromium (exports). Each column is the detail along the blur as a share of the same
// text with no blur; where the two rows differ the preview's motion blur is heavier or lighter than the film's.
// css×k: the layer scaled by k and blur(σ / k), so σ is the blur on screen (how depth of field blurs a scaled layer).
//   node scripts/blur-curve.ts
// CHROMIUM: a Chromium of another Playwright version than this repo's.
import { PNG } from 'pngjs';
import { chromium, webkit, type Browser } from 'playwright';

const PAGE = `<!doctype html><style>
html,body{margin:0;background:#fff}
#L{position:absolute;left:0;top:0;width:1920px;height:1080px;will-change:transform;background:#f4f2fa}
.txt{font:28px sans-serif;line-height:34px;padding:20px;color:#000;white-space:pre}
</style>
<svg width="0" height="0" style="position:absolute"><filter id="f" color-interpolation-filters="sRGB" x="-1%" y="-1%" width="102%" height="102%">
<feGaussianBlur id="g" stdDeviation="0 0"/></filter></svg>
<div id="L"><div class="txt" id="T"></div></div>
<script>T.textContent = Array.from({ length: 30 }, () => 'The quick brown fox jumps over the lazy dog 0123456789 '.repeat(4)).join('\\n');</script>`;

function along(png: Buffer) {
  const { width, height, data } = PNG.sync.read(png);
  const L = (i: number) => 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
  let s = 0;
  for (let y = 0; y < height; y++) for (let x = 1; x < width; x++) s += (L(y * width + x) - L(y * width + x - 1)) ** 2;
  return s / (width * height);
}

const SDS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2, 2.3, 2.6, 3, 4, 6];
const browsers: [string, () => Promise<Browser>][] = [
  ['webkit', () => webkit.launch()],
  ['chromium', () => chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {})],
];
const rows: Record<string, string | number>[] = [];
for (const [name, launch] of browsers) {
  const b = await launch();
  const page = await (await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 })).newPage();
  await page.setContent(PAGE);
  // svg: feGaussianBlur along x, as the motion streak and a shot's whip draw it; css: blur(), as a layer's blur and
  // the lens's depth of field draw it
  for (const [kind, k] of [
    ['svg', 1],
    ['css', 1],
    ['css×2', 2],
    ['css×0.5', 0.5],
  ] as const) {
    const row: Record<string, string | number> = { browser: name, kind };
    let base = 1;
    for (const sd of SDS) {
      await page.evaluate(
        ({ sd, kind, k }) => {
          document.getElementById('g')!.setAttribute('stdDeviation', `${sd} 0`);
          const L = document.getElementById('L')!;
          L.style.transformOrigin = '0 0';
          L.style.transform = `scale(${k})`;
          L.style.filter = !sd ? '' : kind === 'svg' ? 'url(#f)' : `blur(${sd / k}px)`;
        },
        { sd, kind, k },
      );
      await page.waitForTimeout(150);
      const d = along(await page.screenshot({ clip: { x: 100, y: 100, width: 600, height: 300 } }));
      if (!sd) base = d;
      row[`σ${sd}`] = +(d / base).toFixed(3);
    }
    rows.push(row);
  }
  await b.close();
}
console.table(rows);
