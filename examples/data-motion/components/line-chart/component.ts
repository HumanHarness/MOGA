// <line-chart>: a line that draws itself left to right, a soft area filling under it, and a marker riding its tip
// that reads the value under it as it goes, settling on the last one. Gridlines and the axis come in first, each
// period's label as the line reaches it. Keyframe `focus` to push the chart back.
import {
  ARRIVE,
  FADE,
  LABEL,
  POP,
  VALUE,
  attr,
  baseCss,
  clamp,
  fmt,
  h,
  leaveAt,
  niceMax,
  parseRows,
  placesOf,
  s,
  set,
  stageAt,
  text,
  titleRoom,
  unitOf,
  type Ctx,
} from './data.ts';

type Props = {
  data: string;
  title: string;
  unit: string;
  draw: number;
  area: boolean;
  start: number;
  hold: number;
  exit: boolean;
  focus: number;
};

/** A smooth path through points that never swings past them (monotone cubic, Fritsch–Carlson). */
export function smoothPath(pts: [number, number][]): string {
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M${pts[0]![0]},${pts[0]![1]}`;
  const dx: number[] = [],
    m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1]![0] - pts[i]![0]);
    m.push((pts[i + 1]![1] - pts[i]![1]) / (dx[i] || 1));
  }
  const tan = [m[0]!];
  for (let i = 1; i < n - 1; i++) tan.push(m[i - 1]! * m[i]! <= 0 ? 0 : (m[i - 1]! + m[i]!) / 2);
  tan.push(m[n - 2]!);
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      tan[i] = 0;
      tan[i + 1] = 0;
      continue;
    }
    const a = tan[i]! / m[i]!,
      b = tan[i + 1]! / m[i]!,
      r = a * a + b * b;
    if (r > 9) {
      const k = 3 / Math.sqrt(r);
      tan[i] = k * a * m[i]!;
      tan[i + 1] = k * b * m[i]!;
    }
  }
  let d = `M${pts[0]![0].toFixed(2)},${pts[0]![1].toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i]!,
      [x1, y1] = pts[i + 1]!,
      h3 = dx[i]! / 3;
    d += ` C${(x0 + h3).toFixed(2)},${(y0 + tan[i]! * h3).toFixed(2)} ${(x1 - h3).toFixed(2)},${(y1 - tan[i + 1]! * h3).toFixed(2)} ${x1.toFixed(2)},${y1.toFixed(2)}`;
  }
  return d;
}

let measurer: CanvasRenderingContext2D | null = null;
function widest(strings: string[], like: HTMLElement, px: number): number {
  measurer ??= document.createElement('canvas').getContext('2d');
  if (!measurer) return 0;
  const cs = getComputedStyle(like);
  measurer.font = `${cs.fontStyle} ${cs.fontWeight} ${px}px ${cs.fontFamily}`;
  return Math.max(0, ...strings.map((w) => measurer!.measureText(w).width));
}

let uid = 0;

export default class LineChart extends HTMLElement {
  private p?: {
    stage: HTMLElement;
    title: HTMLElement;
    svg: SVGElement;
    grid: SVGElement[];
    ticks: HTMLElement[];
    xs: HTMLElement[];
    area: SVGElement;
    clip: SVGElement;
    line: SVGElement;
    dot: SVGElement;
    halo: SVGElement;
    bubble: HTMLElement;
  };
  private shown = '';
  private geom = '';
  private len = 0;

  build(p: Props) {
    const rows = parseRows(p.data);
    const id = `lc${++uid}`;
    const title = h('div', 'title', p.title);
    const svg = s('svg', { class: 'abs plot' });
    const defs = s('defs');
    const grad = s('linearGradient', { id: `${id}g`, x1: 0, y1: 0, x2: 0, y2: 1 });
    grad.append(
      s('stop', { offset: 0, 'stop-color': 'var(--md-sys-color-primary)', 'stop-opacity': 0.28 }),
      s('stop', { offset: 1, 'stop-color': 'var(--md-sys-color-primary)', 'stop-opacity': 0 }),
    );
    const clipPath = s('clipPath', { id: `${id}c` });
    const clip = s('rect', { x: 0, y: 0, width: 0, height: 0 });
    clipPath.append(clip);
    defs.append(grad, clipPath);
    const grid = Array.from({ length: 5 }, (_, i) => s('line', { class: i === 0 ? 'axis' : 'grid' }));
    const area = s('path', { fill: `url(#${id}g)`, 'clip-path': `url(#${id}c)` });
    const line = s('path', { class: 'line', fill: 'none' });
    const halo = s('circle', { class: 'halo' });
    const dot = s('circle', { class: 'dot' });
    svg.append(defs, ...grid, area, line, halo, dot);
    const ticks = grid.map(() => h('div', 'abs label tick'));
    const xs = rows.map((r) => h('div', 'abs label x', r.label));
    const bubble = h('div', 'abs value bubble');
    const stage = h('div', 'stage', title, svg, ...ticks, ...xs, bubble);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('line-chart') +
          `
        line-chart .plot { left: 0; top: 0; overflow: visible; }
        line-chart .grid { stroke: var(--md-sys-color-outline-variant); stroke-dasharray: 2 10; }
        line-chart .axis { stroke: var(--md-sys-color-outline-variant); }
        line-chart .line { stroke: var(--md-sys-color-primary); stroke-linecap: round; stroke-linejoin: round; }
        line-chart .dot { fill: var(--md-sys-color-primary); stroke: var(--md-sys-color-surface); }
        line-chart .halo { fill: var(--md-sys-color-primary); opacity: 0.18; }
        line-chart .tick { text-align: right; }
        line-chart .x { text-align: center; }
        line-chart .bubble { background: var(--md-sys-color-primary); color: var(--md-sys-color-on-primary); border-radius: 0.36em; padding: 0.2em 0.42em; transform-origin: 50% 100%; }
      `,
      ),
      stage,
    );
    this.p = { stage, title, svg, grid, ticks, xs, area, clip, line, dot, halo, bubble };
    this.shown = JSON.stringify([p.data, p.title]);
    this.geom = '';
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify([p.data, p.title])) this.build(p);
    const P = this.p!;
    const rows = parseRows(p.data);
    const n = rows.length;
    const u = unitOf(ctx);
    const W = ctx.width || 1600;
    const H = ctx.height || 900;
    set(this, 'fontSize', `${u}px`);
    set(P.title, 'display', p.title ? '' : 'none');
    const places = placesOf(...rows.map((r) => r.value));
    const lo = Math.min(0, ...rows.map((r) => r.value));
    const { max, step } = niceMax(Math.max(1e-9, ...rows.map((r) => r.value)) - lo);
    const tickPx = LABEL * 0.8 * u;
    const tickText = P.grid.map((_, i) => fmt(lo + step * i, placesOf(step, lo)));
    const finalText = fmt(rows.at(-1)?.value ?? 0, places) + p.unit;
    const left = widest(tickText, P.ticks[0]!, tickPx) + 24 * u;
    const bubbleW = widest([finalText], P.bubble, VALUE * u) + 0.84 * VALUE * u;
    const right = bubbleW / 2 + 8 * u;
    const top = titleRoom(p.title) * u + VALUE * u * 1.9;
    const bottom = H - (LABEL * u * 1.2 + 20 * u);
    const xAt = (i: number) => left + ((W - left - right) * i) / Math.max(1, n - 1);
    const yAt = (v: number) => bottom - ((v - lo) / max) * (bottom - top);
    const pts = rows.map((r, i) => [xAt(i), yAt(r.value)] as [number, number]);

    const key = `${W}x${H}|${p.data}|${p.title}|${p.unit}|${u}`;
    if (key !== this.geom) {
      this.geom = key;
      attr(P.svg, 'width', W);
      attr(P.svg, 'height', H);
      attr(P.svg, 'viewBox', `0 0 ${W} ${H}`);
      const d = smoothPath(pts);
      attr(P.line, 'd', d);
      attr(P.line, 'stroke-width', (7 * u).toFixed(2));
      attr(P.area, 'd', n > 1 ? `${d} L${xAt(n - 1)},${bottom} L${xAt(0)},${bottom} Z` : '');
      this.len = n > 1 ? (P.line as SVGPathElement).getTotalLength() : 0;
      attr(P.line, 'stroke-dasharray', `${this.len} ${this.len + 1}`);
      attr(P.dot, 'r', (11 * u).toFixed(2));
      attr(P.dot, 'stroke-width', (5 * u).toFixed(2));
      P.grid.forEach((g, i) => {
        const y = yAt(lo + step * i);
        attr(g, 'x1', left);
        attr(g, 'x2', W - right + bubbleW / 2 - 8 * u);
        attr(g, 'y1', y);
        attr(g, 'y2', y);
        attr(g, 'stroke-width', (2 * u).toFixed(2));
        const tk = P.ticks[i]!;
        text(tk, tickText[i]!);
        set(tk, 'fontSize', `${LABEL * 0.8}em`);
        set(tk, 'width', `${left - 24 * u}px`);
        set(tk, 'left', '0px');
        set(tk, 'top', `${y - tickPx * 0.6}px`);
      });
      // at most about seven period labels, evenly picked, always the first and last
      const every = Math.max(1, Math.ceil(n / 7));
      P.xs.forEach((x, i) => {
        const shown = i % every === 0 || i === n - 1;
        set(x, 'display', shown ? '' : 'none');
        set(x, 'width', `${200 * u}px`);
        set(x, 'left', `${xAt(i) - 100 * u}px`);
        set(x, 'top', `${bottom + 20 * u}px`);
      });
    }

    const s0 = p.start + 0.35;
    const drawLen = Math.max(0.4, p.draw);
    const landed = s0 + drawLen + 0.5;
    const out = leaveAt(ctx, landed, p.hold);
    stageAt(P.stage, p.title ? P.title : null, t, p.start, landed, out, p.exit, p.focus, u, ctx);

    // the frame first: the axis and gridlines fade up from the bottom, their values with them
    P.grid.forEach((g, i) => {
      const o = clamp(ctx.ease(FADE, t - p.start - i * 0.05)).toFixed(3);
      set(g, 'opacity', o);
      set(P.ticks[i]!, 'opacity', o);
    });
    // then the line: drawn on a gentle in-out so its tip glides; the area fills behind the tip
    const k = clamp(ctx.ease({ curve: 'inOut(2)', dur: drawLen }, t - s0));
    attr(P.line, 'stroke-dashoffset', (this.len * (1 - k)).toFixed(2));
    set(P.line, 'opacity', t >= s0 ? '1' : '0');
    let hx = pts[0]?.[0] ?? 0,
      hy = pts[0]?.[1] ?? 0;
    if (this.len > 0) {
      const at = (P.line as SVGPathElement).getPointAtLength(this.len * k);
      hx = at.x;
      hy = at.y;
    }
    attr(P.clip, 'width', Math.max(0, hx).toFixed(2));
    attr(P.clip, 'height', H);
    set(P.area, 'opacity', p.area === false ? '0' : '1');
    // each period's label arrives as the tip reaches it
    P.xs.forEach((x, i) => {
      const reach = n > 1 ? (xAt(i) - left) / (W - left - right) : 0;
      const at = s0 + reach * drawLen * 0.85;
      set(x, 'opacity', clamp(ctx.ease(FADE, t - at + 0.15)).toFixed(3));
    });
    // the marker rides the tip, reading the value under it; it pops in as the line starts and settles on the last value
    const pop = Math.max(0, ctx.ease(POP, t - s0));
    const v = lo + ((bottom - hy) / Math.max(1, bottom - top)) * max;
    const settled = k >= 0.999 ? (rows.at(-1)?.value ?? v) : v;
    attr(P.dot, 'cx', hx.toFixed(2));
    attr(P.dot, 'cy', hy.toFixed(2));
    attr(P.dot, 'transform', `translate(${hx} ${hy}) scale(${pop.toFixed(4)}) translate(${-hx} ${-hy})`);
    const pulse = clamp(ctx.ease(ARRIVE, t - s0 - drawLen));
    attr(P.halo, 'cx', hx.toFixed(2));
    attr(P.halo, 'cy', hy.toFixed(2));
    attr(P.halo, 'r', (11 * u * (1 + 1.6 * pulse) * pop).toFixed(2));
    set(P.halo, 'opacity', (0.18 * (1 - pulse * 0.4)).toFixed(3));
    text(P.bubble, fmt(settled, places) + p.unit);
    const bw = bubbleW;
    set(P.bubble, 'left', `${hx - bw / 2}px`);
    set(P.bubble, 'width', `${bw}px`);
    set(P.bubble, 'textAlign', 'center');
    set(P.bubble, 'boxSizing', 'border-box');
    set(P.bubble, 'top', `${hy - VALUE * u * 1.75}px`);
    set(P.bubble, 'transform', `scale(${pop.toFixed(4)})`);
    set(P.bubble, 'opacity', clamp(pop * 1.5).toFixed(3));
  }
}
