// <spot-light>: dims everything but one place. The hole closes in from the whole frame onto its target like an iris,
// then follows x, y, w, h when they are keyed, so it can hop from one thing to the next; a thin ring can outline it.
// Put it over the whole frame. For a real zoom, key the composition's or group's camera with it.
import { MOVE, baseCss, clamp, h, mix, set, type Ctx } from './ui.ts';

type Props = { x: number; y: number; w: number; h: number; shape: 'rect' | 'circle'; radius: number; dim: number; ring: boolean; iris: number };

const FADE = { curve: 'inOutCubic', dur: 0.4 };

export default class Spotlight extends HTMLElement {
  private p?: { hole: HTMLElement };

  build() {
    const hole = h('div', 'hole');
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('spot-light') +
          `
        spot-light { overflow: hidden; }
        spot-light .hole { position: absolute; left: 0; top: 0; box-sizing: border-box; will-change: transform; }
      `,
      ),
      hole,
    );
    this.p = { hole };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const { hole } = this.p!;
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    const circle = p.shape === 'circle';
    let w = Math.max(1, p.w ?? 480);
    let hh = Math.max(1, p.h ?? 300);
    if (circle) w = hh = Math.max(w, hh);
    const cx = p.x ?? W / 2;
    const cy = p.y ?? H / 2;
    // iris: the hole starts as big as the frame (around its target) and closes in
    const iris = clamp(p.iris ?? 0.9, 0, 3);
    const k = iris > 0 ? clamp(ctx.ease(MOVE, t / iris, 1)) : 1;
    const big = 2.2 * Math.hypot(W, H);
    const ww = mix(big, w, k);
    const hhh = mix(big * (circle ? 1 : H / W), hh, k);
    const out = Number.isFinite(ctx.duration) ? clamp(ctx.ease(FADE, t - (ctx.duration - 0.4))) : 0;
    const dim = clamp(p.dim ?? 0.55) * Math.min(clamp(t / 0.3), 1 - out);
    const r = circle ? '50%' : `${Math.max(0, p.radius ?? 20).toFixed(1)}px`;
    set(hole, 'width', `${ww.toFixed(2)}px`);
    set(hole, 'height', `${hhh.toFixed(2)}px`);
    set(hole, 'borderRadius', r);
    set(hole, 'transform', `translate(${(cx - ww / 2).toFixed(2)}px, ${(cy - hhh / 2).toFixed(2)}px)`);
    const scrim = `color-mix(in srgb, var(--md-sys-color-scrim, #000) ${(dim * 100).toFixed(1)}%, transparent)`;
    const ring =
      p.ring === false
        ? ''
        : `inset 0 0 0 ${Math.max(1.5, H / 540).toFixed(2)}px color-mix(in srgb, var(--md-sys-color-primary) ${(k * (1 - out) * 100).toFixed(0)}%, transparent), `;
    set(hole, 'boxShadow', `${ring}0 0 0 ${(2 * big).toFixed(0)}px ${scrim}`);
  }
}
