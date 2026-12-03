// <shutter-wipe>: a transition as a machine's shutter. Bars of uneven height slam across the frame one after another,
// each starting slow and stopping hard, until the frame is covered; the shots change underneath; then the bars carry on
// across and off the other side. In ink, in the accent, or ink with an accent bar or two. Seeded, so every render
// matches. Place it over the whole frame, on top, centred on the cut between two shots (about 0.9 s: the cut at its
// middle).
import { baseCss, clamp, exitStyle, h, MECH, palette, rng, set, themeOf, type Ctx, type Look } from './kit.ts';

type Props = Look & {
  bars: number;
  palette: 'ink' | 'accent' | 'mix' | 'paper';
  direction: 'left' | 'right';
  seed: number;
  hold: number;
  spread: number;
  progress: number;
};

export default class ShutterWipe extends HTMLElement {
  private root?: HTMLElement;

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.root) {
      this.root = h('div');
      this.root.style.cssText = 'position:absolute;inset:0;overflow:hidden;';
      this.replaceChildren(h('style', '', baseCss('shutter-wipe')), this.root);
    }
    const W = ctx.width || 1920,
      H = ctx.height || 1080;
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const n = Math.max(2, Math.min(24, Math.round(p.bars ?? 9)));
    const r = rng(Math.round(p.seed ?? 11) + 1);
    // uneven heights that add up to the frame
    const hs = Array.from({ length: n }, () => 0.4 + r());
    const sum = hs.reduce((a, b) => a + b, 0);
    const spread = clamp(p.spread ?? 0.4, 0, 0.8);
    const delays = Array.from({ length: n }, () => r() * spread);
    const delaysOut = Array.from({ length: n }, () => r() * spread);
    const accentAt = new Set([Math.floor(r() * n), Math.floor(r() * n)]);

    // progress: 0 → 1 covers, 1 → 2 uncovers; -1 runs on the element's own clock, covered at its middle
    let pr = p.progress ?? -1;
    if (pr < 0) {
      const D = Number.isFinite(ctx.duration) && ctx.duration > 0 ? ctx.duration : 0.9;
      const hold = clamp(p.hold ?? 0.05, 0, D / 2);
      const half = (D - hold) / 2;
      pr = t < half ? t / half : t < half + hold ? 1 : 1 + (t - half - hold) / half;
    }
    pr = clamp(pr, 0, 2);

    if (this.root.childElementCount !== n) this.root.replaceChildren(...Array.from({ length: n }, () => h('i')));
    const fromRight = (p.direction ?? 'left') === 'left';
    let y = 0;
    [...this.root.children].forEach((e, i) => {
      const bh = (hs[i]! / sum) * H;
      const cin = MECH(clamp((pr - delays[i]!) / (1 - delays[i]!)));
      const cout = MECH(clamp((pr - 1 - delaysOut[i]!) / (1 - delaysOut[i]!)));
      // covering: the bar's leading edge crosses from one side; uncovering: its trailing edge follows it off
      let a = (1 - cin) * W,
        b = W - cout * W;
      if (!fromRight) [a, b] = [W - b, W - a];
      const col = p.palette === 'accent' ? c.signal : p.palette === 'paper' ? c.paper : p.palette === 'mix' && accentAt.has(i) ? c.signal : c.bar;
      const el = e as HTMLElement;
      set(el, 'position', 'absolute');
      set(el, 'display', 'block');
      set(el, 'left', `${a.toFixed(2)}px`);
      set(el, 'width', `${Math.max(0, b - a + 1).toFixed(2)}px`);
      set(el, 'top', `${Math.floor(y)}px`);
      set(el, 'height', `${Math.ceil(bh) + 1}px`);
      set(el, 'background', col);
      y += bh;
    });
    exitStyle(this.root, t, ctx, 'none');
  }
}
