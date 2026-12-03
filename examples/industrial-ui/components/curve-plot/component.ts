// <curve-plot>: the motion's curves, drawn. Small plots side by side, each a hairline square whose curve draws itself
// out with a dot riding its end, labelled under it (a wide English label over a short Chinese one); then, if `bars` is
// on, three heavy bars slam in from the right one after another, the middle one in the accent, the way a mechanical
// motion stops hard. Curves are `LABEL|中文|snap` (snap, mech or ease, or four numbers x1,y1,x2,y2). Fills its box.
import {
  baseCss,
  bezier,
  CJK,
  decode,
  exitStyle,
  h,
  MECH,
  palette,
  rows,
  s,
  set,
  step,
  text,
  useFont,
  themeOf,
  type Ctx,
  type Look,
  font,
  weightVars,
} from './kit.ts';

type Props = Look & { curves: string; bars: boolean; step: number };

const NAMED: Record<string, [number, number, number, number]> = { snap: [0.16, 1, 0.3, 1], mech: [0.7, 0, 0.2, 1], ease: [0.2, 0.7, 0.1, 1] };

export default class CurvePlot extends HTMLElement {
  private p?: { root: HTMLElement; plots: HTMLElement; bars: HTMLElement };

  build() {
    const plots = h('div', 'plots');
    const bars = h('div', 'bars', h('i'), h('i'), h('i'));
    const root = h('div', 'root', plots, bars);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('curve-plot') +
          `
        curve-plot .root { position: absolute; inset: 0; }
        curve-plot .plots { position: absolute; left: 0; top: 0; right: 0; display: flex; }
        curve-plot .plot svg { display: block; overflow: visible; }
        curve-plot .plot .cn { font-family: ${CJK}; }
        curve-plot .bars { position: absolute; right: 0; bottom: 0; display: flex; flex-direction: column; align-items: flex-end; }
        curve-plot .bars i { display: block; transform-origin: 100% 0; }
      `,
      ),
      root,
    );
    this.p = { root, plots, bars };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    weightVars(this, ctx);
    if (!this.p) this.build();
    useFont(ctx);
    const q = this.p!;
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const W = ctx.width || 640,
      H = ctx.height || 420;
    const cs = rows(p.curves ?? '');
    const n = Math.max(1, cs.length);
    const gap = 40 * (W / 640);
    const sz = Math.min((W - gap * (n - 1)) / n, H * 0.5);
    const u = sz / 180;
    const f = ctx.frame;
    set(q.plots, 'gap', `${gap}px`);
    if (q.plots.childElementCount !== cs.length)
      q.plots.replaceChildren(
        ...cs.map(() =>
          h(
            'div',
            'plot',
            s(
              'svg',
              {},
              s('path', { class: 'axis', fill: 'none' }),
              s('path', { class: 'curve', fill: 'none' }),
              s('circle', { class: 'dot' }),
              s('circle', { class: 'end' }),
            ) as unknown as Node,
            h('div', 'eyebrow lab'),
            h('div', 'cn'),
          ),
        ),
      );
    const every = p.step ?? 0.3;
    cs.forEach(([label, cn, curve], i) => {
      const e = q.plots.children[i] as HTMLElement;
      const svg = e.firstChild as SVGElement;
      const [axis, path, dot, end] = [...svg.children] as SVGElement[];
      const nums = (curve ?? '').split(',').map(Number);
      const cp = nums.length === 4 && nums.every(Number.isFinite) ? (nums as [number, number, number, number]) : (NAMED[curve ?? 'snap'] ?? NAMED.snap!);
      const fn = bezier(...cp);
      svg.setAttribute('width', String(sz));
      svg.setAttribute('height', String(sz));
      const at = i * every;
      const ka = step(t, at, 0.42, MECH);
      axis.setAttribute('d', `M0 0V${sz * ka}M0 ${sz}H${sz * ka}`);
      axis.setAttribute('stroke', c.ink);
      axis.setAttribute('stroke-width', String(Math.max(1, u)));
      // the curve, sampled; drawn out over 0.6 s with its dot on the drawn end
      const kd = step(t, at + 0.2, 0.6, (x) => x);
      let d = '';
      const N = 48;
      let ex = 0,
        ey = sz;
      for (let j = 0; j <= Math.round(N * kd); j++) {
        const x = j / N;
        const y = fn(x);
        ex = x * sz;
        ey = sz - y * sz;
        d += `${j ? 'L' : 'M'}${ex.toFixed(1)} ${ey.toFixed(1)}`;
      }
      path.setAttribute('d', d);
      path.setAttribute('stroke', c.ink);
      path.setAttribute('stroke-width', String(2.4 * u));
      dot.setAttribute('cx', String(ex));
      dot.setAttribute('cy', String(ey));
      dot.setAttribute('r', String(5 * u));
      dot.setAttribute('fill', c.signal);
      dot.setAttribute('stroke', c.ink);
      dot.setAttribute('stroke-width', String(1.2 * u));
      dot.setAttribute('opacity', kd > 0 ? '1' : '0');
      end.setAttribute('cx', '0');
      end.setAttribute('cy', String(sz));
      end.setAttribute('r', String(3 * u));
      end.setAttribute('fill', c.ink);
      const [, lab, cnE] = [...e.children] as HTMLElement[];
      text(
        lab!,
        decode(
          label ?? '',
          step(t, at + 0.3, 0.36, (x) => x),
          f,
          9 + i,
        ),
      );
      set(lab!, 'fontSize', font(ctx, 'label', u));
      set(lab!, 'marginTop', `${(18 * u).toFixed(2)}px`);
      text(cnE!, cn ?? '');
      set(cnE!, 'fontSize', font(ctx, 'label', u));
      set(cnE!, 'color', c.ink2);
      set(cnE!, 'opacity', step(t, at + 0.4, 0.3).toFixed(3));
    });

    // three heavy bars stopping hard, the middle one in the accent
    const on = p.bars !== false;
    set(q.bars, 'display', on ? 'flex' : 'none');
    set(q.bars, 'gap', `${(14 * u).toFixed(2)}px`);
    const bAt = cs.length * every + 0.4;
    [...q.bars.children].forEach((e, i) => {
      const el = e as HTMLElement;
      set(el, 'width', `${(64 * u).toFixed(2)}px`);
      set(el, 'height', `${(16 * u).toFixed(2)}px`);
      set(el, 'background', i === 1 ? c.signal : c.ink);
      set(el, 'transform', `scaleX(${step(t, bAt + i * 0.1, 0.36, MECH).toFixed(4)})`);
    });
    exitStyle(q.root, t, ctx, p.exit);
  }
}
