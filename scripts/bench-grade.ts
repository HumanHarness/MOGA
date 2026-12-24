// What an adjustment element costs (docs/decisions/grading.md), on one 4 s composition in three versions: plain, graded
// (exposure, contrast, saturation, white balance) and graded with a 33³ LUT.
//   node scripts/bench-grade.ts [--channel msedge|chrome] [--size 1920x1080] [--fit 960] [--no-render]
// --channel runs the stage page in an installed browser (its real GPU) instead of Playwright's Chromium (in the cloud,
// SwiftShader: a GPU in software, so the slowest case). --fit shows the stage that many pixels wide, as the Studio's
// preview fits it to its pane (default: at its own size). For each version, on the stage page (the preview's page):
//   seek   ms from asking for a frame to it being on screen (p50, p95)
//   play   frames per second the clock kept while playing, and the slowest frame (p95, ms)
//   pass   ms the adjustment canvas takes to draw a frame (snapshot, shader, copy back; p50)
// and with the renderer (cold, nothing cached): seconds for the whole composition. Writes out/bench/grade.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';

process.env.MOGA_JSON_STAGE ??= '1'; // it measures the JSON stage

const REPO = path.resolve(import.meta.dirname, '..');
const arg = (k: string) => {
  const i = process.argv.indexOf(k);
  return i < 0 ? undefined : process.argv[i + 1];
};
const channel = arg('--channel');
const [W, H] = (arg('--size') ?? '1920x1080').split('x').map(Number);
const shown = Number(arg('--fit') ?? W);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-grade-'));
fs.cpSync(path.join(REPO, 'examples/sample'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const ctx = createContext(dir);
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

// a teal-orange look: shadows to teal, highlights to orange
const N = 33;
const rows = [`LUT_3D_SIZE ${N}`];
for (let b = 0; b < N; b++)
  for (let g = 0; g < N; g++)
    for (let r = 0; r < N; r++) {
      const [R, G, B] = [r, g, b].map((v) => v / (N - 1));
      const l = 0.2126 * R + 0.7152 * G + 0.0722 * B;
      const k = (l - 0.5) * 0.3;
      rows.push([R + k, G + k * 0.2, B - k].map((v) => Math.min(1, Math.max(0, v)).toFixed(5)).join(' '));
    }
const lut = path.join(dir, 'look.cube');
fs.writeFileSync(lut, rows.join('\n'));

// every frame differs: bands of colour slide, a card moves, a title fades in
const doc = {
  version: 2,
  meta: { title: 'bench', width: W, height: H, fps: 30, background: '#1b2330' },
  elements: [
    ...['#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e88e5', '#8e24aa'].map((fill, i) => ({
      id: `band${i}`,
      type: 'shape',
      end: 4,
      props: { x: W / 2, y: ((i + 0.5) * H) / 6, w: W, h: H / 6, fill },
      keyframes: {
        x: [
          { t: 0, v: W / 2 - i * 40 },
          { t: 4, v: W / 2 + i * 40 },
        ],
      },
      allow: { crowded: 'bands of colour', overlap: 'bands of colour' },
    })),
    {
      id: 'card',
      type: 'shape',
      end: 4,
      props: { x: W / 4, y: H / 2, w: H / 3, h: H / 3, radius: 48, fill: '#ffffff' },
      keyframes: {
        x: [
          { t: 0, v: W / 4 },
          { t: 4, v: (3 * W) / 4 },
        ],
      },
      allow: { overlap: 'a card over the bands' },
    },
    {
      id: 'title',
      type: 'text',
      end: 4,
      props: {
        text: 'Graded frame',
        x: W / 2,
        y: H * 0.85,
        w: W * 0.7,
        h: H / 8,
        fontSize: Math.round(H / 15),
        fontWeight: 700,
        color: '#ffffff',
        align: 'center',
      },
      keyframes: {
        opacity: [
          { t: 0, v: 0.2 },
          { t: 4, v: 1 },
        ],
      },
      allow: { overlap: 'a title over the bands' },
    },
  ],
};
const grade = { exposure: 0.2, contrast: 0.25, saturation: 1.15, temperature: 0.2 };
const VERSIONS = { plain: undefined, graded: grade, 'graded + LUT': { ...grade, lut, lutMix: 1 } };
for (const [name, g] of Object.entries(VERSIONS)) {
  const id = name.replace(/\W+/g, '-');
  await run('put_composition', { name: id, composition: doc });
  if (g) await run('add_adjustment', { composition: id, at: 7, ...g });
}

const q = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : NaN;
};
const server = await listen(createStageHandler(ctx.project), 0);
const browser = await chromium.launch(channel ? { channel } : {});
const page0 = await browser.newPage();
const gpu = await page0.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
  return dbg ? String(gl!.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : 'unknown';
});
await page0.close();
const results: Record<string, Record<string, unknown>> = {};
for (const name of Object.keys(VERSIONS)) {
  const id = name.replace(/\W+/g, '-');
  const page = await browser.newPage({ viewport: { width: shown, height: Math.round((shown * H) / W) } });
  await page.goto(`http://127.0.0.1:${(server.address() as { port: number }).port}/runtime/stage.html`);
  await page.evaluate((c) => postMessage(JSON.stringify({ type: 'load', composition: c }), '*'), id);
  await page.waitForFunction(() => typeof window.TOTAL === 'number');
  await page.evaluate((k) => (document.getElementById('stage')!.style.transform = `scale(${k})`), shown / W);
  await page.waitForTimeout(500);
  const r = await page.evaluate(async () => {
    const pass: number[] = [];
    const c = document.querySelector('canvas.adjust') as (HTMLCanvasElement & { onpaint: ((e: Event) => void) | null }) | null;
    if (c?.onpaint) {
      const draw = c.onpaint;
      c.onpaint = (e) => {
        const t0 = performance.now();
        draw.call(c, e);
        pass.push(performance.now() - t0);
      };
    }
    const seeks: number[] = [];
    for (let k = 0; k < 40; k++) {
      const t0 = performance.now();
      window.MOGA.scrub((k * 3) / 30);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      seeks.push(performance.now() - t0);
    }
    const stamps: number[] = [];
    await new Promise<void>((done) =>
      window.MOGA.play(0, (t) => {
        stamps.push(performance.now());
        if (t === null || stamps.length > 90) {
          window.MOGA.pause();
          done();
        }
      }),
    );
    const gaps = stamps.slice(1).map((s, i) => s - stamps[i]);
    return { seeks, gaps, pass, exact: !!c };
  });
  results[name] = {
    exact: r.exact,
    'seek p50': q(r.seeks, 0.5),
    'seek p95': q(r.seeks, 0.95),
    'play fps': +(1000 / (r.gaps.reduce((a, b) => a + b, 0) / r.gaps.length)).toFixed(1),
    'play p95': q(r.gaps, 0.95),
    'pass p50': q(r.pass, 0.5),
  };
  await page.close();
}
await browser.close();
server.close();
if (!process.argv.includes('--no-render'))
  for (const name of Object.keys(VERSIONS)) {
    const t0 = performance.now();
    await run('render', { composition: name.replace(/\W+/g, '-') });
    results[name]['render s'] = +((performance.now() - t0) / 1000).toFixed(1);
  }
await ctx.renderer.close();
console.log(`${W}×${H} shown ${shown} wide, ${channel ?? 'Playwright Chromium'}, ${gpu}`);
console.table(results);
fs.mkdirSync(path.join(REPO, 'out/bench'), { recursive: true });
fs.writeFileSync(path.join(REPO, 'out/bench/grade.json'), JSON.stringify({ size: [W, H], shown, channel: channel ?? null, gpu, results }, null, 2));
fs.rmSync(dir, { recursive: true, force: true });
