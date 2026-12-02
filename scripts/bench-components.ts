// What a project's own component costs next to a kit component and a code layer drawing the same thing: six progress
// rings filling up in one scene each, on a fresh copy of examples/tobs.
//   kit       <m3e-progress kind=circular>, value keyframed (the m3e-kit element)
//   project   <progress-ring>, value keyframed (components/progress-ring/, an SVG in a shadow root)
//   code      a code layer per ring whose window.seek draws the same SVG (a sandboxed frame each)
//   node scripts/bench-components.ts      prints a table and writes out/bench/components.json
// For each scene, on the stage page (the preview's page) at the preview's size, as bench-code.ts measures:
//   load ms, play p50/p95 ms of work per frame stepping forward (paint, style and layout; not the wait for vsync),
//   seek p50/p95 ms to a random frame;
// and with the renderer, cold (frame cache emptied): frames per second on 1 and 3 workers.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { registry } from '../ops/registry.ts';
import { createContext } from '../ops/context.ts';
import { createStageHandler, listen } from '../ops/stage-server.ts';

const REPO = path.resolve(import.meta.dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'moga-bench-components-'));
fs.cpSync(path.join(REPO, 'examples/tobs'), dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}out`) });
const ctx = createContext(dir);
const run = (name: string, input: Record<string, unknown>): Promise<any> => registry.run(name, input, ctx);

const DRAW = `const NS = 'http://www.w3.org/2000/svg';
function ring(root) {
  root.innerHTML = '<svg viewBox="0 0 100 100" style="width:100%;height:100%;transform:rotate(-90deg)"><circle cx="50" cy="50" r="42" fill="none" stroke-width="10" opacity=".2"/><circle class="arc" cx="50" cy="50" r="42" fill="none" stroke-width="10" pathLength="1" stroke-linecap="round"/></svg><b style="position:absolute;inset:0;display:grid;place-items:center;font:700 64px/1 sans-serif"></b>';
  return { circles: root.querySelectorAll('circle'), arc: root.querySelector('.arc'), label: root.querySelector('b') };
}
function draw(r, value, color) {
  for (const c of r.circles) c.setAttribute('stroke', color);
  r.arc.setAttribute('stroke-dasharray', value + ' 2');
  r.label.textContent = Math.round(value * 100) + '%';
  r.label.style.color = color;
}`;
const RING = `${DRAW}
export default class ProgressRing extends HTMLElement {
  renderAt(t, props) {
    if (!this.r) {
      const root = this.attachShadow({ mode: 'open' });
      root.innerHTML = '<style>:host{position:relative}</style><div style="position:absolute;inset:0"></div>';
      this.r = ring(root.lastElementChild);
    }
    draw(this.r, props.value, props.color);
  }
}`;
const page = (delay: number) => `<div id="r" style="position:relative;width:100vw;height:100vh"></div>
<script>
${DRAW}
const r = ring(document.getElementById('r'));
const color = window.MOGA_CODE.colors['md.sys.color.primary'];
// the same move as the keyframes: 0 → 0.9 over 2 s from ${delay} s, ease out cubic
window.seek = (t) => { const k = Math.min(1, Math.max(0, (t - ${delay}) / 2)); draw(r, 0.9 * (1 - Math.pow(1 - k, 3)), color); };
</script>`;

await run('put_component', {
  tag: 'progress-ring',
  code: RING,
  schema: {
    title: 'Progress ring',
    description: 'A ring that fills to a value',
    properties: { value: { type: 'number', default: 0, 'x-m3e-animatable': true }, color: { type: 'string', default: '{md.sys.color.primary}' } },
  },
});
const SCENES = ['kit', 'project', 'code'] as const;
const at = (i: number) => ({ x: 480 + (i % 3) * 480, y: 330 + Math.floor(i / 3) * 420 });
const ease = { curve: 'outCubic', dur: 2 };
const layer = (kind: (typeof SCENES)[number], i: number) => {
  const box = { ...at(i), w: 320, h: 320 };
  const delay = +(0.2 + i * 0.15).toFixed(2);
  if (kind === 'code') return { id: `ring${i}`, type: 'code', props: { ...box, html: page(delay), drive: 'seek' } };
  const tag = kind === 'kit' ? 'm3e-progress' : 'progress-ring';
  const attrs = kind === 'kit' ? { kind: 'circular', length: 320, thickness: 32, wavy: false, value: 0 } : { value: 0 };
  return {
    id: `ring${i}`,
    type: 'component',
    props: { ...box, tag, attrs },
    anim: [{ prop: 'attr:value', at: delay, from: 0, to: 0.9, ease }],
  };
};
await run('put_composition', {
  name: 'bench',
  composition: {
    version: 1,
    meta: { title: 'Components bench', width: 1920, height: 1080, fps: 30, theme: 'light' },
    scenes: SCENES.map((id, k) => ({
      id,
      start: k * 4,
      end: (k + 1) * 4,
      background: '{md.sys.color.surface}',
      layers: Array.from({ length: 6 }, (_, i) => layer(id, i)),
    })),
  },
});

const c = ctx.project.compiled({ composition: 'bench' });
const fps = c.meta.fps;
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
  for (const id of SCENES) {
    const sc = c.groups.find((x) => x.id === id)!;
    const first = Math.round(sc.start * fps) + 1,
      last = Math.round(sc.end * fps) - 1;
    const p = await browser.newPage({ viewport: { width: 960, height: 540 } });
    await p.goto(`http://127.0.0.1:${port}/runtime/stage.html`);
    const t0 = Date.now();
    await p.evaluate(async (n) => {
      (window as any).TOTAL = undefined;
      postMessage(JSON.stringify({ type: 'load', composition: 'bench' }), '*');
      while (typeof (window as any).TOTAL !== 'number') await new Promise((r) => setTimeout(r, 5));
      await window.renderFrameIndex(n);
    }, first);
    results[`${id}.load.ms`] = Date.now() - t0;
    const timed = (frames: number[]) =>
      p.evaluate(async (fs) => {
        const out: number[] = [];
        for (const f of fs) {
          const t = performance.now();
          await window.renderFrameIndex(f);
          // the frame's own work: painting the document and the style and layout it causes, without the wait for vsync
          void document.getElementById('stage')!.getBoundingClientRect();
          out.push(performance.now() - t);
          await new Promise((r) => requestAnimationFrame(() => r(null)));
        }
        return out;
      }, frames);
    // warm once, then measure
    await timed([first + 1, first + 2]);
    const play = await timed(Array.from({ length: Math.min(90, last - first) }, (_, k) => first + 1 + k));
    results[`${id}.play.p50ms`] = q(play, 0.5);
    results[`${id}.play.p95ms`] = q(play, 0.95);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * (last - first) + first;
    const seek = await timed(Array.from({ length: 30 }, () => Math.round(rnd())));
    results[`${id}.seek.p50ms`] = q(seek, 0.5);
    results[`${id}.seek.p95ms`] = q(seek, 0.95);
    await p.close();
  }
} finally {
  await browser.close();
  server.close();
}

// ---- the renderer (cold: the frame cache is emptied before each)
for (const id of SCENES)
  for (const workers of [1, 3]) {
    await run('clean', {});
    const t0 = Date.now();
    const r = await run('render', { composition: 'bench', element: id, workers, out: `out/bench-${id}-${workers}.mp4` });
    const sec = (Date.now() - t0) / 1000;
    results[`${id}.render.w${workers}.fps`] = +(r.frames / sec).toFixed(1);
  }
await ctx.renderer.close();

fs.mkdirSync(path.join(REPO, 'out/bench'), { recursive: true });
fs.writeFileSync(path.join(REPO, 'out/bench/components.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
console.table(
  SCENES.map((id) => {
    const v = (k: string) => results[`${id}.${k}`];
    return {
      scene: id,
      'load ms': v('load.ms'),
      'play p50/p95 ms': `${v('play.p50ms')} / ${v('play.p95ms')}`,
      'seek p50/p95 ms': `${v('seek.p50ms')} / ${v('seek.p95ms')}`,
      'render 1w fps': v('render.w1.fps'),
      'render 3w fps': v('render.w3.fps'),
    };
  }),
);
console.log(`project: ${dir}`);
