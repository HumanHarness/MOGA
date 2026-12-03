// <dumbbell-chart>: before and after, row by row. Each row's earlier value lands as a hollow dot, then a bar stretches
// from it to the later value with a filled dot riding its head and the later value counting beside it; the change
// lands in a chip at the row's end. A legend names the two moments. Keyframe `focus` to push it back.
import {
  ARRIVE,
  COUNT,
  FADE,
  GROW,
  LABEL,
  POP,
  VALUE,
  baseCss,
  clamp,
  fmt,
  h,
  leaveAt,
  mix,
  niceMax,
  parseRows,
  placesOf,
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
  before: string;
  after: string;
  start: number;
  hold: number;
  exit: boolean;
  focus: number;
};

type Row = { label: HTMLElement; track: HTMLElement; bar: HTMLElement; a: HTMLElement; b: HTMLElement; value: HTMLElement; chip: HTMLElement };

let measurer: CanvasRenderingContext2D | null = null;
function widest(strings: string[], like: HTMLElement, px: number): number {
  measurer ??= document.createElement('canvas').getContext('2d');
  if (!measurer) return 0;
  const cs = getComputedStyle(like);
  measurer.font = `${cs.fontStyle} ${cs.fontWeight} ${px}px ${cs.fontFamily}`;
  return Math.max(0, ...strings.map((w) => measurer!.measureText(w).width));
}

/** A change as a reader sees it: signed, in the rows' own places and unit. */
export const deltaText = (from: number, to: number, places: number, unit: string) => `${to - from >= 0 ? '+' : '−'}${fmt(Math.abs(to - from), places)}${unit}`;

export default class DumbbellChart extends HTMLElement {
  private p?: { stage: HTMLElement; title: HTMLElement; legend: HTMLElement; rows: Row[] };
  private shown = '';

  build(p: Props) {
    const data = parseRows(p.data);
    const title = h('div', 'title', p.title);
    const legend = h('div', 'abs legend', h('span', 'key a'), h('span', 'label', p.before), h('span', 'key b'), h('span', 'label', p.after));
    const rows = data.map((r) => ({
      label: h('div', 'abs label', r.label),
      track: h('div', 'abs track'),
      bar: h('div', 'abs bar'),
      a: h('div', 'abs dot a'),
      b: h('div', 'abs dot b'),
      value: h('div', 'abs value'),
      chip: h('div', 'abs chip'),
    }));
    const stage = h('div', 'stage', title, legend, ...rows.flatMap((r) => [r.label, r.track, r.bar, r.a, r.b, r.value, r.chip]));
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('dumbbell-chart') +
          `
        dumbbell-chart .track { background: var(--md-sys-color-surface-container-highest); border-radius: 999px; }
        dumbbell-chart .bar { background: var(--md-sys-color-primary); border-radius: 999px; }
        dumbbell-chart .dot { border-radius: 50%; box-sizing: border-box; }
        dumbbell-chart .dot.a { background: var(--md-sys-color-surface); border: solid var(--md-sys-color-outline); }
        dumbbell-chart .dot.b { background: var(--md-sys-color-primary); border: solid var(--md-sys-color-surface); }
        dumbbell-chart .chip { font-size: ${LABEL}em; font-weight: 700; line-height: 1; padding: 0.3em 0.5em; border-radius: 999px; text-align: center; box-sizing: border-box;
          background: var(--md-sys-color-tertiary-container); color: var(--md-sys-color-on-tertiary-container); }
        dumbbell-chart .chip.down { background: var(--md-sys-color-error-container); color: var(--md-sys-color-on-error-container); }
        dumbbell-chart .legend { display: flex; align-items: center; right: 0; }
        dumbbell-chart .key { display: inline-block; width: 24em; height: 24em; border-radius: 50%; box-sizing: border-box; margin-right: 10em; }
        dumbbell-chart .key.a { border: 5em solid var(--md-sys-color-outline); }
        dumbbell-chart .key.b { background: var(--md-sys-color-primary); }
        dumbbell-chart .key.b { margin-left: 40em; }
      `,
      ),
      stage,
    );
    this.p = { stage, title, legend, rows };
    this.shown = JSON.stringify([p.data, p.title, p.before, p.after]);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify([p.data, p.title, p.before, p.after])) this.build(p);
    const P = this.p!;
    const data = parseRows(p.data).map((r) => ({ ...r, from: r.from ?? 0 }));
    const n = data.length;
    const u = unitOf(ctx);
    const W = ctx.width || 1600;
    const H = ctx.height || 900;
    set(this, 'fontSize', `${u}px`);
    set(P.title, 'display', p.title ? '' : 'none');
    const legendOn = !!(p.before || p.after);
    set(P.legend, 'display', legendOn ? '' : 'none');
    const places = placesOf(...data.flatMap((r) => [r.value, r.from]));
    const { max } = niceMax(Math.max(1e-9, ...data.flatMap((r) => [r.value, r.from])));
    const labelPx = LABEL * u;
    const valuePx = VALUE * u;
    const chips = data.map((r) => deltaText(r.from, r.value, places, p.unit));
    const first = P.rows[0];
    const labelW = first
      ? Math.min(
          W * 0.3,
          widest(
            data.map((r) => r.label),
            first.label,
            labelPx,
          ),
        )
      : 0;
    const chipW = first ? widest(chips, first.chip, labelPx) + labelPx * 1.1 : 0;
    const valueW = first
      ? widest(
          data.map((r) => fmt(r.value, places) + p.unit),
          first.value,
          valuePx,
        )
      : 0;
    const x0 = labelW + (labelW > 0 ? 32 * u : 0);
    const x1 = W - chipW - 40 * u - valueW - 20 * u;
    const top = titleRoom(p.title) * u + (legendOn ? labelPx * 1.2 + 32 * u : 0);
    const rowH = (H - top) / Math.max(1, n);
    const dot = Math.min(rowH * 0.42, 40 * u);
    const xAt = (v: number) => x0 + (Math.max(0, v) / max) * (x1 - x0);

    const each = n > 1 ? Math.min(0.16, 1 / (n - 1)) : 0;
    const s0 = p.start + 0.3;
    const landed = s0 + each * Math.max(0, n - 1) + 0.35 + COUNT.dur;
    const out = leaveAt(ctx, landed, p.hold);
    const l = stageAt(P.stage, p.title ? P.title : null, t, p.start, landed, out, p.exit, p.focus, u, ctx);

    set(P.legend, 'top', `${titleRoom(p.title) * u}px`);
    set(P.legend, 'fontSize', `${u}px`);
    set(P.legend, 'opacity', clamp(ctx.ease(FADE, t - p.start - 0.1)).toFixed(3));

    P.rows.forEach((R, i) => {
      const r = data[i]!;
      const s = t - s0 - i * each;
      const cy = top + rowH * (i + 0.5);
      const xa = xAt(r.from);
      const xb = xAt(r.value);
      // the row's frame: label and track
      const fr = clamp(ctx.ease(FADE, s + 0.2));
      set(R.label, 'width', `${labelW}px`);
      set(R.label, 'left', '0px');
      set(R.label, 'top', `${cy - labelPx * 0.6}px`);
      set(R.label, 'textAlign', 'right');
      set(R.label, 'overflow', 'hidden');
      set(R.label, 'textOverflow', 'ellipsis');
      set(R.label, 'opacity', fr.toFixed(3));
      const tw = clamp(ctx.ease(ARRIVE, s + 0.2));
      set(R.track, 'left', `${x0}px`);
      set(R.track, 'top', `${cy - 3 * u}px`);
      set(R.track, 'height', `${6 * u}px`);
      set(R.track, 'width', `${(x1 - x0) * tw}px`);
      // the earlier value lands as a hollow dot
      const pa = Math.max(0, ctx.ease(POP, s));
      set(R.a, 'left', `${xa - dot / 2}px`);
      set(R.a, 'top', `${cy - dot / 2}px`);
      set(R.a, 'width', `${dot}px`);
      set(R.a, 'height', `${dot}px`);
      set(R.a, 'borderWidth', `${Math.max(2, dot * 0.16)}px`);
      set(R.a, 'transform', `scale(${pa.toFixed(4)})`);
      // then the bar stretches to the later one, the filled dot riding its head
      const g = Math.max(0, ctx.ease(GROW, s - 0.35)) * (1 - l * 0.6);
      const c = clamp(ctx.ease(COUNT, s - 0.35));
      const head = mix(xa, xb, g);
      const thick = dot * 0.36;
      set(R.bar, 'left', `${Math.min(xa, head)}px`);
      set(R.bar, 'width', `${Math.abs(head - xa)}px`);
      set(R.bar, 'top', `${cy - thick / 2}px`);
      set(R.bar, 'height', `${thick}px`);
      const pb = Math.max(0, ctx.ease(POP, s - 0.3));
      set(R.b, 'left', `${head - dot / 2}px`);
      set(R.b, 'top', `${cy - dot / 2}px`);
      set(R.b, 'width', `${dot}px`);
      set(R.b, 'height', `${dot}px`);
      set(R.b, 'borderWidth', `${Math.max(2, dot * 0.12)}px`);
      set(R.b, 'transform', `scale(${pb.toFixed(4)})`);
      // the later value counts beside its dot, on the far side from the earlier one
      const v = mix(r.from, r.value, c);
      text(R.value, fmt(v, places) + p.unit);
      const up = r.value >= r.from;
      set(R.value, 'top', `${cy - valuePx * 0.5}px`);
      set(R.value, 'left', up ? `${head + dot / 2 + 16 * u}px` : '');
      set(R.value, 'right', up ? '' : `${W - (head - dot / 2 - 16 * u)}px`);
      set(R.value, 'opacity', clamp(ctx.ease(FADE, s - 0.4)).toFixed(3));
      // the change lands in a chip once the bar has
      R.chip.classList.toggle('down', !up);
      text(R.chip, chips[i]!);
      const pc = Math.max(0, ctx.ease(POP, s - 0.35 - COUNT.dur * 0.55));
      set(R.chip, 'width', `${chipW}px`);
      set(R.chip, 'left', `${W - chipW}px`);
      set(R.chip, 'top', `${cy - labelPx * 0.8}px`);
      set(R.chip, 'transform', `scale(${pc.toFixed(4)})`);
      set(R.chip, 'opacity', clamp(pc * 2).toFixed(3));
    });
  }
}
