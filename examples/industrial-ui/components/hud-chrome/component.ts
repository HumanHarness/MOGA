// <hud-chrome>: the frame a whole film sits in, as a machine's operating screen. A hairline border inset from the
// edges, the film's name, chapter and section at the top left, its date, tempo and metre at the top right, and along the
// bottom a running timecode, the phase, a ruler of beats with a playhead, the bar number and four beat lights. Under it
// all, faint contour lines (or a grid or hatching). Every number is real: the timecode and bars count from the film's
// own clock (`clock` + the element's time) at `bpm`. Place it over the whole frame, below everything else; give each
// section its own copy with `clock` set to where that section starts, so the counters run on across cuts.
import {
  alpha,
  attr,
  baseCss,
  clamp,
  decode,
  exitStyle,
  h,
  hatch,
  MECH,
  palette,
  rng,
  s,
  set,
  step,
  text,
  useFont,
  themeOf,
  type Ctx,
  type Look,
  typeSize,
  weightVars,
  weightCss,
} from './kit.ts';

type Props = Look & {
  title: string;
  code: string;
  chapter: string;
  section: string;
  date: string;
  bpm: number;
  meter: number;
  phase: number;
  clock: number;
  ground: 'contours' | 'grid' | 'hatch' | 'plain';
  seed: number;
  enter: boolean;
};

const TICKS = 32;

/** Contour lines of a seeded smooth field over w×h, as one SVG path (marching squares over value noise). */
function contours(w: number, h: number, seed: number): string {
  const r = rng(seed);
  const G = 12;
  const lat = Array.from({ length: (G + 1) * (G + 1) }, () => r());
  const ip = (a: number, b: number, k: number) => a + (b - a) * (k * k * k * (k * (k * 6 - 15) + 10));
  const noise = (x: number, y: number) => {
    const xi = Math.floor(x) % G,
      yi = Math.floor(y) % G;
    const xf = x - Math.floor(x),
      yf = y - Math.floor(y);
    const at = (i: number, j: number) => lat[(j % (G + 1)) * (G + 1) + (i % (G + 1))]!;
    return ip(ip(at(xi, yi), at(xi + 1, yi), xf), ip(at(xi, yi + 1), at(xi + 1, yi + 1), xf), yf);
  };
  const field = (x: number, y: number) => noise(x * 3.2, y * 3.2) * 0.62 + noise(x * 6.4 + 3.1, y * 6.4 + 1.7) * 0.28 + noise(x * 12.8 + 7, y * 12.8 + 5) * 0.1;
  const cell = Math.max(w, h) / 110;
  const nx = Math.ceil(w / cell) + 1,
    ny = Math.ceil(h / cell) + 1;
  const v: number[] = [];
  const S = Math.max(w, h);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) v.push(field((i * cell) / S, (j * cell) / S));
  let d = '';
  const LEVELS = 22;
  for (let l = 1; l < LEVELS; l++) {
    const iso = 0.12 + (0.76 * l) / LEVELS;
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const a = v[j * nx + i]!,
          b = v[j * nx + i + 1]!,
          c = v[(j + 1) * nx + i + 1]!,
          e = v[(j + 1) * nx + i]!;
        const idx = (a > iso ? 8 : 0) | (b > iso ? 4 : 0) | (c > iso ? 2 : 0) | (e > iso ? 1 : 0);
        if (idx === 0 || idx === 15) continue;
        const x0 = i * cell,
          y0 = j * cell;
        const top = [x0 + (cell * (iso - a)) / (b - a), y0];
        const right = [x0 + cell, y0 + (cell * (iso - b)) / (c - b)];
        const bottom = [x0 + (cell * (iso - e)) / (c - e), y0 + cell];
        const left = [x0, y0 + (cell * (iso - a)) / (e - a)];
        const segs: number[][][] = {
          1: [[left, bottom]],
          2: [[bottom, right]],
          3: [[left, right]],
          4: [[top, right]],
          5: [
            [left, top],
            [bottom, right],
          ],
          6: [[top, bottom]],
          7: [[left, top]],
          8: [[left, top]],
          9: [[top, bottom]],
          10: [
            [left, bottom],
            [top, right],
          ],
          11: [[top, right]],
          12: [[left, right]],
          13: [[bottom, right]],
          14: [[left, bottom]],
        }[idx]!;
        for (const [p, q] of segs) d += `M${p![0]!.toFixed(1)} ${p![1]!.toFixed(1)}L${q![0]!.toFixed(1)} ${q![1]!.toFixed(1)}`;
      }
  }
  return d;
}

export default class HudChrome extends HTMLElement {
  private p?: Record<string, HTMLElement>;
  private svg?: { root: SVGElement; ground: SVGElement; frame: SVGElement; ticks: SVGElement; head: SVGElement };
  private key = '';

  build() {
    const mk = (cls: string) => h('div', cls);
    const p = {
      root: mk('root'),
      ground: mk('ground'),
      tl: mk('tl eyebrow'),
      tlTitle: h('b'),
      tlSec: h('span', 'sec'),
      tr: mk('tr eyebrow num'),
      tc: mk('bl eyebrow num'),
      phase: mk('ph eyebrow num'),
      bar: mk('br eyebrow num'),
      lights: mk('lights'),
    };
    p.tl.append(p.tlTitle, p.tlSec);
    for (let i = 0; i < 4; i++) p.lights.append(h('i'));
    const root = s('svg', { class: 'lines' });
    const ground = s('path', { fill: 'none' });
    const frame = s('path', { fill: 'none' });
    const ticks = s('path', { fill: 'none' });
    const head = s('rect');
    root.append(ground, frame, ticks, head);
    this.svg = { root, ground, frame, ticks, head };
    p.root.append(p.ground, root as unknown as HTMLElement, p.tl, p.tr, p.tc, p.phase, p.bar, p.lights);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('hud-chrome') +
          `
        hud-chrome .root, hud-chrome .ground, hud-chrome svg.lines { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
        hud-chrome .tl, hud-chrome .tr, hud-chrome .bl, hud-chrome .ph, hud-chrome .br { position: absolute; transform: translateY(-50%); }
        hud-chrome .tl b { font-weight: ${weightCss('bold')}; margin-right: 1.6em; }
        hud-chrome .tl .sec { opacity: 0.62; }
        hud-chrome .lights { position: absolute; display: flex; transform: translateY(-50%); }
        hud-chrome .lights i { display: block; box-sizing: border-box; }
      `,
      ),
      p.root,
    );
    this.p = p;
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    weightVars(this, ctx);
    if (!this.p) this.build();
    useFont(ctx);
    const q = this.p!;
    const g = this.svg!;
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const W = ctx.width || 1920,
      H = ctx.height || 1080;
    const u = Math.min(W / 1920, H / 1080);
    const m = 48 * u;
    const enter = p.enter !== false;
    const kIn = enter ? step(t, 0, 0.62, MECH) : 1;
    const kTxt = enter ? clamp((t - 0.2) / 0.36) : 1;
    attr(g.root, 'viewBox', `0 0 ${W} ${H}`);

    // the ground: drawn once per size and seed
    const ground = p.ground || 'contours';
    const key = `${W}x${H}/${p.seed ?? 7}/${ground}`;
    if (key !== this.key) {
      this.key = key;
      attr(g.ground, 'd', ground === 'contours' ? contours(W, H, p.seed ?? 7) : '');
      if (ground === 'grid') {
        let d = '';
        const step = 80 * u;
        for (let x = m; x < W - m; x += step) d += `M${x.toFixed(1)} ${m}V${H - m}`;
        for (let y = m; y < H - m; y += step) d += `M${m} ${y.toFixed(1)}H${W - m}`;
        attr(g.ground, 'd', d);
      }
    }
    attr(g.ground, 'stroke', alpha(c.ink, ground === 'grid' ? 0.07 : 0.13));
    attr(g.ground, 'stroke-width', (1 * Math.max(u, 0.75)).toFixed(2));
    set(g.ground, 'opacity', (enter ? step(t, 0.1, 0.6) : 1).toFixed(3));
    set(q.ground, 'background', ground === 'hatch' ? hatch(c.ink, u) : 'none');
    set(q.ground, 'opacity', ground === 'hatch' ? '0.35' : '1');

    // the border: four hairlines drawn out from the corners
    const fw = W - 2 * m,
      fh = H - 2 * m;
    const lx = (fw / 2) * kIn,
      ly = (fh / 2) * kIn;
    attr(
      g.frame,
      'd',
      `M${m} ${m}h${lx}M${W - m} ${m}h${-lx}M${m} ${H - m}h${lx}M${W - m} ${H - m}h${-lx}M${m} ${m}v${ly}M${m} ${H - m}v${-ly}M${W - m} ${m}v${ly}M${W - m} ${H - m}v${-ly}`,
    );
    attr(g.frame, 'stroke', alpha(c.ink, 0.28));
    attr(g.frame, 'stroke-width', Math.max(1, u).toFixed(2));

    // the counters, all from the film's clock
    const now = Math.max(0, (p.clock ?? 0) + t);
    const fps = ctx.fps || 30;
    const fr = Math.floor(now * fps + 1e-6);
    const pad = (n: number, l = 2) => String(n).padStart(l, '0');
    const tc = `TC ${pad(Math.floor(fr / fps / 3600))}:${pad(Math.floor(fr / fps / 60) % 60)}:${pad(Math.floor(fr / fps) % 60)}:${pad(fr % fps)}`;
    const bpm = p.bpm || 115;
    const meter = Math.max(1, Math.round(p.meter || 4));
    const beats = (now * bpm) / 60;
    const beat = Math.floor(beats + 1e-6);
    const bar = Math.floor(beat / meter) + 1;

    const fs = typeSize(ctx, 'micro') * u;
    for (const e of [q.tl, q.tr, q.tc, q.phase, q.bar]) {
      set(e, 'fontSize', `${fs.toFixed(2)}px`);
      set(e, 'color', c.ink);
      set(e, 'opacity', clamp(kTxt * 3).toFixed(3));
    }
    const yTop = m / 2 + 2 * u,
      yBot = H - m / 2 - 2 * u;
    set(q.tl, 'left', `${m}px`);
    set(q.tl, 'top', `${yTop}px`);
    set(q.tr, 'right', `${m}px`);
    set(q.tr, 'top', `${yTop}px`);
    set(q.tc, 'left', `${m}px`);
    set(q.tc, 'top', `${yBot}px`);
    set(q.phase, 'left', `${392 * u}px`);
    set(q.phase, 'top', `${yBot}px`);
    set(q.bar, 'right', `${m + 84 * u}px`);
    set(q.bar, 'top', `${yBot}px`);
    const f = ctx.frame;
    text(q.tlTitle, decode(`${p.title ?? '// INDUSTRIAL-UI'}  ${p.code ?? 'PV-001'}`, kTxt, f, 3));
    text(q.tlSec, decode(`${p.chapter ?? '00'}  ${p.section ?? ''}`, kTxt, f, 5));
    text(q.tr, decode(`${p.date ?? '2026.12.04'}  ·  ${bpm} BPM  ·  ${meter}/4`, kTxt, f, 7));
    text(q.tc, tc);
    text(q.phase, `PHASE ${pad(Math.max(0, Math.round(p.phase ?? 1)))}`);
    text(q.bar, `BAR ${pad(bar, 3)}`);

    // the ruler: a tick a beat, a taller one a bar, and the playhead on the current beat
    const rx0 = 522 * u,
      rx1 = W - 300 * u;
    const gap = (rx1 - rx0) / (TICKS - 1);
    let d = '';
    for (let i = 0; i < TICKS; i++) {
      const x = rx0 + i * gap;
      const tall = i % meter === 0 ? 7 : 4;
      if (rx0 + i * gap > rx0 + (rx1 - rx0) * kIn) break;
      d += `M${x.toFixed(1)} ${(yBot + 3 * u).toFixed(1)}v${(-tall * u).toFixed(1)}`;
    }
    attr(g.ticks, 'd', d);
    attr(g.ticks, 'stroke', alpha(c.ink, 0.55));
    attr(g.ticks, 'stroke-width', Math.max(1, u).toFixed(2));
    const pos = (beats % TICKS) / TICKS;
    attr(g.head, 'x', (rx0 + pos * (rx1 - rx0 + gap) - 1.25 * u).toFixed(1));
    attr(g.head, 'y', (yBot - 9 * u).toFixed(1));
    attr(g.head, 'width', (2.5 * u).toFixed(2));
    attr(g.head, 'height', (14 * u).toFixed(1));
    attr(g.head, 'fill', c.ink);
    set(g.head, 'opacity', kIn.toFixed(3));

    // four beat lights: the current beat lit in the accent
    set(q.lights, 'right', `${m}px`);
    set(q.lights, 'top', `${yBot}px`);
    set(q.lights, 'gap', `${3 * u}px`);
    set(q.lights, 'opacity', kTxt.toFixed(3));
    const lights = [...q.lights.children] as HTMLElement[];
    lights.forEach((e, i) => {
      set(e, 'display', i < meter ? 'block' : 'none');
      set(e, 'width', `${12 * u}px`);
      set(e, 'height', `${12 * u}px`);
      set(e, 'border', `${Math.max(1, 1.2 * u).toFixed(2)}px solid ${c.ink}`);
      set(e, 'background', i === beat % meter ? c.signal : 'transparent');
    });
    exitStyle(q.root, t, ctx, p.exit ?? 'none');
  }
}
