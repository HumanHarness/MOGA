// <bar-chart>: bars that grow one after another, each value counting up as it rides the end of its bar.
// Rows (labels on the left, bars growing right) read best for long labels and rankings; columns (bars growing up,
// labels under them) for a few periods side by side. `highlight` names one bar drawn in the primary colour while the
// rest step back; with none, every bar is primary. Keyframe `focus` to push the chart back.
import {
  COUNT,
  FADE,
  GROW,
  LABEL,
  VALUE,
  titleRoom,
  attr,
  baseCss,
  clamp,
  fmt,
  h,
  leaveAt,
  parseRows,
  placesOf,
  set,
  stageAt,
  text,
  unitOf,
  type Ctx,
} from './data.ts';

type Props = {
  data: string;
  title: string;
  unit: string;
  orient: 'rows' | 'columns';
  highlight: string;
  start: number;
  hold: number;
  exit: boolean;
  focus: number;
};

type Bar = { bar: HTMLElement; label: HTMLElement; value: HTMLElement };

let measurer: CanvasRenderingContext2D | null = null;
/** The widest of these strings, in px, in an element's font at a size. */
function widest(strings: string[], like: HTMLElement, px: number): number {
  measurer ??= document.createElement('canvas').getContext('2d');
  if (!measurer) return 0;
  const cs = getComputedStyle(like);
  measurer.font = `${cs.fontStyle} ${cs.fontWeight} ${px}px ${cs.fontFamily}`;
  return Math.max(0, ...strings.map((w) => measurer!.measureText(w).width));
}

/** Seconds between one bar and the next: 0.12 s, squeezed so the last starts within 0.9 s. */
export const eachOf = (n: number) => (n > 1 ? Math.min(0.12, 0.9 / (n - 1)) : 0);

export default class BarChart extends HTMLElement {
  private p?: { stage: HTMLElement; title: HTMLElement; base: HTMLElement; bars: Bar[] };
  private shown = '';

  build(p: Props) {
    const rows = parseRows(p.data);
    const title = h('div', 'title', p.title);
    const base = h('div', 'abs base');
    const bars = rows.map((r) => ({ bar: h('div', 'abs bar'), label: h('div', 'abs label', r.label), value: h('div', 'abs value') }));
    const stage = h('div', 'stage', title, base, ...bars.flatMap((b) => [b.bar, b.label, b.value]));
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('bar-chart') +
          `
        bar-chart .bar { background: var(--md-sys-color-primary); will-change: transform; }
        bar-chart .bar.dim { background: color-mix(in srgb, var(--md-sys-color-primary) 26%, var(--md-sys-color-surface-container-highest)); }
        bar-chart .value.hi { color: var(--md-sys-color-primary); }
        bar-chart .base { background: var(--md-sys-color-outline-variant); }
      `,
      ),
      stage,
    );
    this.p = { stage, title, base, bars };
    this.shown = JSON.stringify([p.data, p.title]);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify([p.data, p.title])) this.build(p);
    const { stage, title, base, bars } = this.p!;
    const rows = parseRows(p.data);
    const u = unitOf(ctx);
    const W = ctx.width || 1600;
    const H = ctx.height || 900;
    set(this, 'fontSize', `${u}px`);
    set(title, 'display', p.title ? '' : 'none');
    const top = titleRoom(p.title) * u;
    const n = rows.length;
    const max = Math.max(1e-9, ...rows.map((r) => r.value));
    const places = placesOf(...rows.map((r) => r.value));
    const finals = rows.map((r) => fmt(r.value, places) + p.unit);
    const each = eachOf(n);
    const s0 = p.start + 0.25;
    const landed = s0 + each * Math.max(0, n - 1) + COUNT.dur;
    const out = leaveAt(ctx, landed, p.hold);
    const l = stageAt(stage, p.title ? title : null, t, p.start, landed, out, p.exit, p.focus, u, ctx);
    const hi = rows.findIndex((r) => p.highlight && r.label === p.highlight);
    const rowsMode = p.orient !== 'columns';
    const valuePx = VALUE * u;
    const labelPx = LABEL * u;
    const valueW = n ? widest(finals, bars[0]!.value, valuePx) : 0;

    if (rowsMode) {
      const labelW = Math.min(
        W * 0.32,
        n
          ? widest(
              rows.map((r) => r.label),
              bars[0]!.label,
              labelPx,
            )
          : 0,
      );
      const gap = labelW > 0 ? 28 * u : 0;
      const x0 = labelW + gap;
      const room = Math.max(10, W - x0 - valueW - 20 * u);
      const rowH = (H - top) / Math.max(1, n);
      const thick = Math.min(rowH * 0.58, 76 * u);
      set(base, 'left', `${x0 - 2 * u}px`);
      set(base, 'top', `${top}px`);
      set(base, 'width', `${2 * u}px`);
      set(base, 'height', `${H - top}px`);
      set(base, 'opacity', clamp(ctx.ease(FADE, t - p.start)).toFixed(3));
      bars.forEach((b, i) => {
        const r = rows[i]!;
        const s = t - s0 - i * each;
        const g = Math.max(0, ctx.ease(GROW, s)) * (1 - l * 0.5);
        const c = clamp(ctx.ease(COUNT, s));
        const cy = top + rowH * (i + 0.5);
        const len = (Math.max(0, r.value) / max) * room;
        b.bar.classList.toggle('dim', hi >= 0 && i !== hi);
        b.value.classList.toggle('hi', hi >= 0 && i === hi);
        set(b.bar, 'left', `${x0}px`);
        set(b.bar, 'top', `${cy - thick / 2}px`);
        set(b.bar, 'width', `${Math.max(0, len)}px`);
        set(b.bar, 'height', `${thick}px`);
        set(b.bar, 'borderRadius', `0 ${Math.min(thick / 2, 14 * u)}px ${Math.min(thick / 2, 14 * u)}px 0`);
        set(b.bar, 'transformOrigin', 'left center');
        set(b.bar, 'transform', `scaleX(${g.toFixed(4)})`);
        set(b.label, 'width', `${labelW}px`);
        set(b.label, 'left', '0px');
        set(b.label, 'top', `${cy - labelPx * 0.6}px`);
        set(b.label, 'textAlign', 'right');
        set(b.label, 'overflow', 'hidden');
        set(b.label, 'textOverflow', 'ellipsis');
        set(b.label, 'opacity', clamp(ctx.ease(FADE, s + 0.15)).toFixed(3));
        set(b.value, 'left', `${x0 + len * g + 16 * u}px`);
        set(b.value, 'top', `${cy - valuePx * 0.5}px`);
        set(b.value, 'opacity', clamp(ctx.ease(FADE, s - 0.1)).toFixed(3));
        text(b.value, fmt(r.value * c, places) + p.unit);
      });
    } else {
      const labelH = labelPx * 1.2 + 18 * u;
      const valueH = valuePx + 16 * u;
      const y0 = H - labelH;
      const room = Math.max(10, y0 - top - valueH);
      const colW = W / Math.max(1, n);
      const thick = Math.min(colW * 0.62, 170 * u);
      set(base, 'left', '0px');
      set(base, 'top', `${y0}px`);
      set(base, 'width', `${W}px`);
      set(base, 'height', `${2 * u}px`);
      set(base, 'opacity', clamp(ctx.ease(FADE, t - p.start)).toFixed(3));
      bars.forEach((b, i) => {
        const r = rows[i]!;
        const s = t - s0 - i * each;
        const g = Math.max(0, ctx.ease(GROW, s)) * (1 - l * 0.5);
        const c = clamp(ctx.ease(COUNT, s));
        const cx = colW * (i + 0.5);
        const len = (Math.max(0, r.value) / max) * room;
        b.bar.classList.toggle('dim', hi >= 0 && i !== hi);
        b.value.classList.toggle('hi', hi >= 0 && i === hi);
        const rad = Math.min(thick / 2, 16 * u);
        set(b.bar, 'left', `${cx - thick / 2}px`);
        set(b.bar, 'top', `${y0 - len}px`);
        set(b.bar, 'width', `${thick}px`);
        set(b.bar, 'height', `${Math.max(0, len)}px`);
        set(b.bar, 'borderRadius', `${rad}px ${rad}px 0 0`);
        set(b.bar, 'transformOrigin', 'center bottom');
        set(b.bar, 'transform', `scaleY(${g.toFixed(4)})`);
        set(b.label, 'width', `${colW}px`);
        set(b.label, 'left', `${cx - colW / 2}px`);
        set(b.label, 'top', `${y0 + 18 * u}px`);
        set(b.label, 'textAlign', 'center');
        set(b.label, 'opacity', clamp(ctx.ease(FADE, s + 0.15)).toFixed(3));
        set(b.value, 'width', `${colW}px`);
        set(b.value, 'left', `${cx - colW / 2}px`);
        set(b.value, 'textAlign', 'center');
        set(b.value, 'top', `${y0 - len * g - valueH}px`);
        set(b.value, 'opacity', clamp(ctx.ease(FADE, s - 0.1)).toFixed(3));
        text(b.value, fmt(r.value * c, places) + p.unit);
      });
    }
    attr(this, 'data-bars', n);
  }
}
