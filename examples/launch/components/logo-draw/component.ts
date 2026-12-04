// <logo-draw>: a mark drawn the way it was designed: its outline traced by a pen, then flooded with colour as the line
// lets go, settling with a small spring; the name rises out of a mask beside it. Give it any SVG path (`d`, in its
// own `view` box) or keep the built-in mark. Holds with a slow push and leaves together.
import { ARRIVE, DRAW, FADE, POP, attr, baseCss, clamp, fitPx, h, leaveAt, mix, s, set, stageAt, text, unitOf, widest, type Ctx } from './launch.ts';

type Props = {
  d: string;
  view: string;
  name: string;
  size: number;
  start: number;
  hold: number;
  exit: boolean;
  focus: number;
};

/** A four-pointed spark: the mark drawn when none is given (MOGA's own, made for this pack). */
export const SPARK = 'M50 6 C56 32 68 44 94 50 C68 56 56 68 50 94 C44 68 32 56 6 50 C32 44 44 32 50 6 Z';

/** A view box as four numbers ("0 0 100 100"); anything else: 0 0 100 100. */
export function viewOf(view: string): [number, number, number, number] {
  const n = String(view ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  return n.length === 4 && n.every(Number.isFinite) && n[2]! > 0 && n[3]! > 0 ? (n as [number, number, number, number]) : [0, 0, 100, 100];
}

export default class LogoDraw extends HTMLElement {
  private p?: { stage: HTMLElement; group: HTMLElement; svg: SVGElement; fillPath: SVGElement; line: SVGElement; mask: HTMLElement; name: HTMLElement };

  build() {
    const svg = s('svg', { class: 'mark' });
    const fillPath = s('path', { class: 'fill' });
    const line = s('path', { class: 'line', fill: 'none' });
    svg.append(fillPath, line);
    const name = h('div', 'name');
    const mask = h('div', 'mask', name);
    const group = h('div', 'group', svg, mask);
    const stage = h('div', 'stage', group);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('logo-draw') +
          `
        logo-draw .group { position: absolute; left: 50%; top: 50%; display: flex; align-items: center; }
        logo-draw .mark { display: block; overflow: visible; flex: none; }
        logo-draw .fill { fill: var(--md-sys-color-primary); }
        logo-draw .line { stroke: var(--md-sys-color-primary); stroke-linecap: round; stroke-linejoin: round; }
        logo-draw .mask { overflow: hidden; padding: 0.08em 0.04em 0.16em; margin: -0.08em -0.04em -0.16em; }
        logo-draw .name { font-weight: 800; letter-spacing: -0.03em; line-height: 1; white-space: nowrap; }
      `,
      ),
      stage,
    );
    this.p = { stage, group, svg, fillPath, line, mask, name };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const P = this.p!;
    const W = ctx.width || 1920;
    const u = unitOf(ctx);
    const [vx, vy, vw, vh] = viewOf(p.view);
    const d = p.d?.trim() || SPARK;
    attr(P.svg, 'viewBox', `${vx} ${vy} ${vw} ${vh}`);
    attr(P.fillPath, 'd', d);
    attr(P.line, 'd', d);
    text(P.name, p.name ?? '');

    // the mark's height; the name's cap height matches about half of it, both fit inside the title-safe width
    const markH = (p.size > 0 ? p.size : 260) * u;
    const markW = (markH * vw) / vh;
    const gap = p.name ? markH * 0.32 : 0;
    let namePx = markH * 0.62;
    namePx = p.name ? fitPx(p.name, P.name, namePx, Math.max(40 * u, W * 0.8 - markW - gap)) : 0;
    set(P.svg, 'width', `${markW}px`);
    set(P.svg, 'height', `${markH}px`);
    set(P.name, 'fontSize', `${namePx}px`);
    set(P.mask, 'marginLeft', `${gap}px`);
    set(P.mask, 'display', p.name ? '' : 'none');
    const nameW = p.name ? widest([p.name], P.name, namePx) : 0;
    const groupW = markW + gap + nameW;
    set(P.group, 'transform', `translate(${(-groupW / 2).toFixed(1)}px, -50%)`);

    // the line traces, then lets go as the colour floods in; the mark settles on a spring
    const s0 = p.start;
    const drawn = clamp(ctx.ease(DRAW, t - s0));
    const len = (P.line as SVGPathElement).getTotalLength?.() || 400;
    const strokeW = Math.max(1.5, (Math.min(vw, vh) / 100) * 4);
    attr(P.line, 'stroke-width', strokeW.toFixed(2));
    attr(P.line, 'stroke-dasharray', `${len.toFixed(1)} ${(len + 4).toFixed(1)}`);
    attr(P.line, 'stroke-dashoffset', (len * (1 - drawn)).toFixed(1));
    const floodAt = s0 + DRAW.dur * 0.8;
    const flood = clamp(ctx.ease(FADE, t - floodAt));
    set(P.fillPath, 'opacity', flood.toFixed(3));
    set(P.line, 'opacity', (t - s0 > 0 ? 1 - flood * 0.9 : 0).toFixed(3));
    const pop = t > floodAt ? ctx.ease(POP, t - floodAt) : 0;
    set(P.svg, 'transform', `scale(${(t > floodAt ? mix(0.92, 1, pop) : 0.92).toFixed(4)})`);

    // the name rises out of its mask as the colour lands
    const nameAt = floodAt + 0.15;
    const r = clamp(ctx.ease(ARRIVE, t - nameAt, 0.8));
    set(P.name, 'transform', `translateY(${((1 - r) * 110).toFixed(2)}%)`);
    set(P.name, 'opacity', clamp(ctx.ease(FADE, t - nameAt)).toFixed(3));

    const landed = nameAt + 0.8;
    stageAt(P.stage, t, landed, leaveAt(ctx, landed, p.hold), p.exit, p.focus, u, ctx);
  }
}
