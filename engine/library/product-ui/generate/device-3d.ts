// Writes ../pages/device-3d.html and ../device-3d.tsx from the stage's <device-3d> (examples/product-ui/components/
// device-3d): its three.js model and lighting are bundled as they are into one self-contained page (a page drawn as an
// <Html> layer may load nothing: docs/decisions/html-pages.md), with the example's two screenshots inlined. Edit the
// stage component there and run this again (node engine/library/product-ui/generate/device-3d.ts).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildSync } from 'esbuild';
import { PNG } from 'pngjs';

// Review the next version on stdout only. Never replace the shipped HTML or TSX in this mode.
const fixture = process.argv.includes('--capture-fixture');
const REPO = path.resolve(import.meta.dirname, '../../../..');
const STAGE = path.join(REPO, 'examples/product-ui/components/device-3d');
const OUT = path.join(import.meta.dirname, '..');

/** A screenshot as a data: URL, scaled to `width` px wide (a PNG; the page inlines it, so it is kept small). */
function shot(file: string, width: number): string {
  const src = PNG.sync.read(fs.readFileSync(file));
  const k = Math.min(1, width / src.width);
  const w = Math.round(src.width * k),
    h = Math.round(src.height * k);
  const out = new PNG({ width: w, height: h });
  // box filter: each target pixel the mean of the source pixels under it
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x / k),
        x1 = Math.max(x0 + 1, Math.floor((x + 1) / k)),
        y0 = Math.floor(y / k),
        y1 = Math.max(y0 + 1, Math.floor((y + 1) / k));
      const sum = [0, 0, 0, 0];
      let n = 0;
      for (let yy = y0; yy < Math.min(y1, src.height); yy++)
        for (let xx = x0; xx < Math.min(x1, src.width); xx++) {
          const i = (yy * src.width + xx) * 4;
          for (let c = 0; c < 4; c++) sum[c] += src.data[i + c]!;
          n++;
        }
      const o = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) out.data[o + c] = Math.round(sum[c]! / Math.max(1, n));
    }
  return 'data:image/png;base64,' + PNG.sync.write(out, { colorType: 2 }).toString('base64');
}

// The page's driver: the stage's renderAt each frame, with the parameters the element keys (window.moga.params) and
// the ctx the stage's runtime gave it. `demo` 1 plays the stage preview's own moves (the turn from −26° to 16° from
// 0.8 s, the screenshot scrolling 300 px from 2.8 s, each on a slow spring) instead of the keyed `turn` and `scroll`.
const driver = `import Device3D from ${JSON.stringify(path.join(STAGE, 'component.ts'))};
customElements.define('device-3d', Device3D);
const el = document.createElement('device-3d');
el.style.cssText = 'position:fixed;inset:0';
document.body.append(el);
const SHOTS = { dashboard: __DASHBOARD__, trails: __TRAILS__ };
const CURVES = {
  outQuart: (k) => 1 - (1 - k) ** 4,
  inOutCubic: (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2),
};
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (e, s, dur = 1) => (CURVES[e && e.curve] || ((k) => k))(clamp(s / ((e && e.dur) || dur)));
// a slow, critically damped spring settled in about \`dur\` seconds
const spring = (s, dur) => (s <= 0 ? 0 : 1 - (1 + (6 * s) / dur) * Math.exp((-6 * s) / dur));
const num = (v, d) => (v === undefined || v === null || v === '' || !Number.isFinite(+v) ? d : +v);
window.seek = () => {};
moga.onFrame((t, p) => {
  p = p || {};
  const demo = num(p.demo, 1) !== 0;
  const device = p.device === 'phone' ? 'phone' : 'laptop';
  const pick = p.shot === 'none' ? '' : SHOTS[p.shot] || (device === 'phone' ? SHOTS.trails : SHOTS.dashboard);
  const props = {
    device,
    src: pick,
    scroll: demo ? 300 * spring(t - 2.8, 1.6) : num(p.scroll, 0),
    screen: '',
    finish: p.finish || 'silver',
    turn: demo ? -26 + 42 * spring(t - 0.8, 5) : num(p.turn, 0),
    tilt: num(p.tilt, 0),
    open: num(p.open, 1),
    float: num(p.float, 0.4),
    zoom: num(p.zoom, 1),
    shadow: num(p.shadow, 1) !== 0,
    enter: p.enter === 'rise' || p.enter === 'none' ? p.enter : 'turn',
  };
  const waits = [];
  el.renderAt(t, props, {
    ease,
    token: () => '',
    width: innerWidth,
    height: innerHeight,
    duration: moga.duration || 6,
    fps: moga.fps || 30,
    frame: Math.round(t * (moga.fps || 30)),
    theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    src: (s) => s,
    wait: (w) => waits.push(w),
  });
  ${fixture ? 'moga.present?.(el.g.canvas);' : ''}
  if (waits.length) return Promise.all(waits);
});
`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'device-3d-'));
const entry = path.join(tmp, 'entry.js');
fs.writeFileSync(entry, driver);
const built = buildSync({ entryPoints: [entry], bundle: true, format: 'iife', minify: true, write: false, legalComments: 'none', target: 'es2022' });
fs.rmSync(tmp, { recursive: true, force: true });
const js = built.outputFiles[0]!.text.replace('__DASHBOARD__', JSON.stringify(shot(path.join(REPO, 'examples/product-ui/media/web-dashboard.png'), 1280)))
  .replace('__TRAILS__', JSON.stringify(shot(path.join(REPO, 'examples/product-ui/media/app-trails.png'), 640)))
  .replaceAll('</script', '<\\/script');

const params = {
  device: { type: 'string', default: 'laptop', group: 'Device' },
  finish: { type: 'string', default: 'silver', group: 'Device' },
  shot: { type: 'string', default: '', group: 'Screen' },
  scroll: { type: 'number', default: 0, min: 0, group: 'Screen' },
  demo: { type: 'number', default: 1, min: 0, max: 1, group: 'Motion' },
  turn: { type: 'number', default: -26, group: 'Motion' },
  tilt: { type: 'number', default: 0, group: 'Motion' },
  open: { type: 'number', default: 1, min: 0, max: 1, group: 'Motion' },
  float: { type: 'number', default: 0.4, min: 0, max: 2, group: 'Motion' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 4, group: 'Motion' },
  shadow: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  enter: { type: 'string', default: 'turn', group: 'Motion' },
};

const page = `<!doctype html>${fixture ? '<meta name="moga-capture" content="canvas-v1">' : ''}
<!-- <device-3d> (examples/product-ui/components/device-3d), written by engine/library/product-ui/generate/device-3d.ts:
a phone or a laptop in real 3D (three.js r170, MIT: examples/product-ui/components/device-3d/THREE-LICENSE.txt),
modelled from rounded shapes, metal lit by a soft studio, glass that catches the light, and a screen showing one of the
example's screenshots. Do not edit: run the generator again. -->
<meta charset="utf-8" />
<script type="application/moga+json">
${JSON.stringify({ params }, null, 2)}
</script>
<style>
  html, body { ${fixture ? 'height: 100%; ' : ''}margin: 0; background: transparent; overflow: hidden; }
</style>
<body>
<script>
${js}
</script>
</body>
`;
const html = path.join(OUT, 'pages/device-3d.html');
if (fixture) process.stdout.write(page);
else fs.writeFileSync(html, page.replace(/[ \t]+$/gm, ''));

const tsx = `// <device-3d> (examples/product-ui/components/device-3d), written by generate/device-3d.ts: a phone or a laptop in
// real 3D (three.js), turning in on its own as the laptop's lid opens, floating gently, its screen scrolling a
// screenshot. It is a web page drawn as a layer (pages/device-3d.html, the stage's own three.js scene), since the engine
// draws no meshes; its parameters go to the page as \`param:\` attributes. \`demo\` 1 plays the stage preview's moves
// (turning from -26° to 16°, the screen scrolling); 0 holds \`turn\` and \`scroll\` as keyed. \`shot\` is the example's
// dashboard (the laptop's) or trails (the phone's) screenshot, or none; a page may load nothing, so a screenshot of the
// project's own is not shown yet. It draws in a 1720 × 1000 box, the device about 80 % of it. A page's \`src\` is a path
// from the project's folder, so the page is named where the package is kept (packages/@moga/product-ui/), as a layer
// packed with pack_layer names its own (ops/layer-package.ts).
// prettier-ignore
export const meta = {"preview":{"duration":6}};
export const params = {
${Object.entries(params)
  .map(
    ([k, v]) =>
      `  ${k}: { type: '${v.type}', default: ${typeof v.default === 'string' ? `'${v.default}'` : v.default}${'min' in v ? `, min: ${v.min}` : ''}${'max' in v ? `, max: ${v.max}` : ''}, group: '${v.group}' },`,
  )
  .join('\n')}
};

export default () => (
  <Html
    id="device"
    src="packages/@moga/product-ui/pages/device-3d.html"
    w={1720}
    h={1000}
${Object.keys(params)
  .map((k) => `    param:${k}={${k}}`)
  .join('\n')}
  />
);
`;
const file = path.join(OUT, 'device-3d.tsx');
if (!fixture) fs.writeFileSync(file, tsx);
// laid out as every file of the repository is
// the page is a minified bundle, left out of formatting (.oxfmtrc.json)
if (!fixture) execFileSync('npx', ['oxfmt', file], { stdio: 'inherit' });
