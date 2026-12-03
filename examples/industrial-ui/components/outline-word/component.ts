// <outline-word>: a huge hollow word or number lying faintly behind a shot (BOOT, 01, R), as a plate stamped on a
// machine. It rises a little into place as it fades in. Anchored at the bottom left of its box (`align` right: the
// bottom right). Put it under the shot's other layers.
import { alpha, baseCss, exitStyle, h, palette, set, SNAP, step, text, useFont, themeOf, type Ctx, type Look, weightVars, weightCss } from './kit.ts';

type Props = Look & { word: string; size: number; strength: number; align: 'left' | 'right'; stroke: number };

export default class OutlineWord extends HTMLElement {
  private w?: HTMLElement;

  renderAt(t: number, p: Props, ctx: Ctx) {
    weightVars(this, ctx);
    if (!this.w) {
      this.w = h('div', 'w');
      this.replaceChildren(
        h(
          'style',
          '',
          baseCss('outline-word') +
            ` outline-word .w { position: absolute; bottom: 0; font-weight: ${weightCss('heavy')}; font-stretch: 125%; line-height: 0.78; white-space: nowrap; color: transparent; }`,
        ),
        this.w,
      );
    }
    useFont(ctx);
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const size = p.size ?? 360;
    text(this.w, p.word ?? '');
    set(this.w, 'fontSize', `${size}px`);
    const right = p.align === 'right';
    set(this.w, 'left', right ? 'auto' : '0');
    set(this.w, 'right', right ? '0' : 'auto');
    set(this.w, 'webkitTextStroke', `${(p.stroke ?? 2.5).toFixed(2)}px ${alpha(c.ink, p.strength ?? 0.16)}`);
    const k = step(t, 0, 0.6, SNAP);
    set(this.w, 'opacity', k.toFixed(3));
    set(this.w, 'transform', `translateY(${((1 - k) * size * 0.08).toFixed(2)}px)`);
    exitStyle(this.w, t, ctx, p.exit ?? 'fade');
  }
}
