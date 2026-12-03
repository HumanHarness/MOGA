// <ring-stat>: a ring that fills to a share while the number in its middle counts with it and its label under
// it. Keyframe `value` to move it from one share to another after it lands (the ring and
// the number follow), and `focus` to push it back.
import { COUNT, LABEL, FADE, POP, attr, baseCss, clamp, fmt, h, leaveAt, mix, placesOf, s, set, stageAt, text, type Ctx } from './data.ts';

type Props = {
  value: number;
  total: number;
  suffix: string;
  label: string;
  start: number;
  hold: number;
  exit: boolean;
  focus: number;
};

export default class RingStat extends HTMLElement {
  private p?: { stage: HTMLElement; svg: SVGElement; track: SVGElement; arc: SVGElement; num: HTMLElement; label: HTMLElement };

  build() {
    const svg = s('svg', { class: 'abs' });
    const track = s('circle', { class: 'track', fill: 'none' });
    const arc = s('circle', { class: 'arc', fill: 'none' });
    svg.append(track, arc);
    const num = h('div', 'abs value num');
    const label = h('div', 'abs label');
    const stage = h('div', 'stage', svg, num, label);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('ring-stat') +
          `
        ring-stat svg { left: 0; top: 0; overflow: visible; }
        ring-stat .track { stroke: var(--md-sys-color-surface-container-highest); }
        ring-stat .arc { stroke: var(--md-sys-color-primary); stroke-linecap: round; }
        ring-stat .num { text-align: center; letter-spacing: -0.02em; }
        ring-stat .label { text-align: center; white-space: normal; text-wrap: balance; }
      `,
      ),
      stage,
    );
    this.p = { stage, svg, track, arc, num, label };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const P = this.p!;
    const W = ctx.width || 640;
    const H = ctx.height || 760;
    // type follows the ring: designed at a 640 px wide box
    const u = Math.max(0.25, Math.min(W, H) / 640);
    set(this, 'fontSize', `${u}px`);
    const total = p.total > 0 ? p.total : 100;
    const share = clamp(p.value / total);
    const places = placesOf(p.value);
    // the ring takes the box less the label's room under it
    const labelPx = LABEL * 1.3 * u;
    const labelH = p.label ? labelPx * 1.25 * 2 + 28 * u : 0;
    const d = Math.min(W, H - labelH) * 0.98;
    const stroke = d * 0.085;
    const r = (d - stroke) / 2;
    const cx = W / 2;
    const cy = d / 2 + (H - labelH - d) / 2;
    attr(P.svg, 'width', W);
    attr(P.svg, 'height', H);
    for (const c of [P.track, P.arc]) {
      attr(c, 'cx', cx);
      attr(c, 'cy', cy);
      attr(c, 'r', r.toFixed(2));
      attr(c, 'stroke-width', stroke.toFixed(2));
    }
    const C = 2 * Math.PI * r;

    const s0 = p.start + 0.2;
    const landed = s0 + 0.3 + COUNT.dur;
    const out = leaveAt(ctx, landed, p.hold);
    const l = stageAt(P.stage, null, t, p.start, landed, out, p.exit, p.focus, u, ctx);

    // the track springs open first, then the arc sweeps from 12 o'clock and the number counts with it
    const open = Math.max(0, ctx.ease(POP, t - p.start));
    set(P.svg, 'transformOrigin', `${cx}px ${cy}px`);
    set(P.svg, 'transform', `scale(${mix(0.6, 1, open).toFixed(4)}) rotate(${((1 - open) * -40).toFixed(2)}deg)`);
    set(P.svg, 'opacity', clamp(ctx.ease(FADE, t - p.start)).toFixed(3));
    const k = clamp(ctx.ease(COUNT, t - s0 - 0.3)) * (1 - l * 0.4);
    const sweep = share * k;
    attr(P.arc, 'stroke-dasharray', `${(C * sweep).toFixed(2)} ${C.toFixed(2)}`);
    attr(P.arc, 'transform', `rotate(-90 ${cx} ${cy})`);
    set(P.arc, 'opacity', sweep > 0.001 ? '1' : '0');

    // the number: sized to sit inside the ring with room to spare
    const numPx = Math.min(r * 0.62, ((r * 1.35) / Math.max(3, (fmt(p.value, places) + p.suffix).length)) * 1.7);
    set(P.num, 'fontSize', `${numPx}px`);
    set(P.num, 'left', `${cx - r}px`);
    set(P.num, 'width', `${2 * r}px`);
    set(P.num, 'top', `${cy - numPx * 0.5}px`);
    text(P.num, fmt(p.value * k, places) + p.suffix);
    set(P.num, 'opacity', clamp(ctx.ease(FADE, t - s0)).toFixed(3));
    set(P.label, 'display', p.label ? '' : 'none');
    text(P.label, p.label);
    set(P.label, 'fontSize', `${labelPx}px`);
    set(P.label, 'left', '0px');
    set(P.label, 'width', `${W}px`);
    set(P.label, 'top', `${cy + d / 2 + 28 * u}px`);
    const la = clamp(ctx.ease(FADE, t - s0 - 0.4));
    set(P.label, 'opacity', la.toFixed(3));
    set(P.label, 'transform', `translateY(${((1 - la) * 16 * u).toFixed(2)}px)`);
  }
}
