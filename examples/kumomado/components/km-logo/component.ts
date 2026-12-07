// <km-logo>: the kumomado mark pops in, then its name types itself beside it after a caret, the pair staying centred
// as the name grows; a line under it can rise in after.
import { BASE, C, MARK, caretOn, clamp, h, ramp, set, spring, svg, text, typedCount, type Ctx } from './km.ts';

type Props = { name: string; size: number; at: number; nameAt: number; cps: number; sub: string; subAt: number; caretTo: number };

export default class KmLogo extends HTMLElement {
  private p?: { row: HTMLElement; mark: SVGSVGElement; name: HTMLElement; caret: HTMLElement; sub: HTMLElement };
  build() {
    const mark = svg(MARK, 'mark');
    const name = h('span', 'name');
    const caret = h('span', 'caret');
    const row = h('div', 'row', mark as unknown as HTMLElement, h('span', 'nm', name, caret));
    const sub = h('div', 'sub');
    this.replaceChildren(
      h(
        'style',
        '',
        BASE('km-logo') +
          `
        km-logo .box { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }
        km-logo .row { display: flex; align-items: center; white-space: nowrap; }
        km-logo .mark { flex: none; filter: drop-shadow(0 18px 40px rgba(109,71,254,.45)); }
        km-logo .nm { display: inline-flex; align-items: center; font-weight: 700; letter-spacing: -0.02em; }
        km-logo .caret { display: inline-block; width: 0.07em; height: 1em; margin-left: 0.06em; border-radius: 0.04em; background: ${C.purple2}; }
        km-logo .sub { color: ${C.mute}; font-weight: 500; white-space: nowrap; }
      `,
      ),
      h('div', 'box', row, sub),
    );
    this.p = { row, mark, name, caret, sub };
  }
  renderAt(t: number, p: Props, _ctx: Ctx) {
    if (!this.p) this.build();
    const P = this.p!;
    const s = p.size;
    const g = clamp(spring(t - p.at, 0.75, 0.25), 0, 1.15);
    set(P.mark, 'width', `${s}px`);
    set(P.mark, 'height', `${s}px`);
    set(P.mark, 'transform', `scale(${g.toFixed(4)})`);
    set(P.mark, 'opacity', clamp((t - p.at) / 0.15).toFixed(3));
    const chars = [...(p.name ?? '')];
    const n = typedCount(t, p.nameAt, p.cps, chars.length);
    text(P.name, chars.slice(0, n).join(''));
    const fs = s * 0.62;
    set(P.row.lastElementChild!, 'font-size', `${fs}px`);
    set(P.row.lastElementChild!, 'margin-left', n > 0 || t > p.nameAt - 0.6 ? `${(s * 0.26).toFixed(1)}px` : '0px');
    const to = p.nameAt + chars.length / p.cps;
    set(P.caret, 'opacity', t > p.nameAt - 0.6 && t < p.caretTo && caretOn(t, p.nameAt, to) ? 1 : 0);
    text(P.sub, p.sub ?? '');
    const k = ramp(t, p.subAt, 0.7);
    set(P.sub, 'font-size', `${(s * 0.26).toFixed(1)}px`);
    set(P.sub, 'margin-top', `${(s * 0.38).toFixed(1)}px`);
    set(P.sub, 'opacity', k.toFixed(3));
    set(P.sub, 'transform', `translateY(${((1 - k) * 24).toFixed(1)}px)`);
    set(P.sub, 'filter', `blur(${((1 - k) * 8).toFixed(1)}px)`);
  }
}
