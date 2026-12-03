// <chip-grid>: a grid of small cut-corner tiles, each an ink number tag over a bold Chinese label, stepping in one
// after another; the current one is filled with the accent and has a bar at its left. Keyframe `active` to move the
// current tile: between two whole numbers the accent slides from one tile to the next. Tiles are `No.021|label` lines.
// Fills its box.
import {
  baseCss,
  CJK,
  clamp,
  cut,
  exitStyle,
  h,
  MECH,
  palette,
  rows,
  set,
  SNAP,
  step,
  text,
  useFont,
  themeOf,
  type Ctx,
  type Look,
  font,
  weightVars,
  weightCss,
} from './kit.ts';

type Props = Look & { tiles: string; columns: number; active: number; activeAt: number; gap: number };

export default class ChipGrid extends HTMLElement {
  private root?: HTMLElement;

  renderAt(t: number, p: Props, ctx: Ctx) {
    weightVars(this, ctx);
    if (!this.root) {
      this.root = h('div', 'root');
      this.replaceChildren(
        h(
          'style',
          '',
          baseCss('chip-grid') +
            `
          chip-grid .root { position: absolute; inset: 0; display: grid; }
          chip-grid .tile { position: relative; overflow: hidden; }
          chip-grid .tile .fill { position: absolute; inset: 0; transform-origin: 0 0; }
          chip-grid .tile .bar { position: absolute; left: 0; top: 0; bottom: 0; transform-origin: 0 0; }
          chip-grid .tile .no { position: absolute; font-weight: ${weightCss('bold')}; font-stretch: 112%; }
          chip-grid .tile .label { position: absolute; font-family: ${CJK}; font-weight: ${weightCss('heavy')}; white-space: nowrap; }
        `,
        ),
        this.root,
      );
    }
    useFont(ctx);
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const ts = rows(p.tiles ?? '');
    const cols = Math.max(1, Math.round(p.columns ?? 3));
    const nrows = Math.max(1, Math.ceil(ts.length / cols));
    const W = ctx.width || 600,
      H = ctx.height || 360;
    const gap = p.gap ?? 14;
    const tw = (W - gap * (cols - 1)) / cols,
      th = (H - gap * (nrows - 1)) / nrows;
    const u = th / 100;
    set(this.root, 'gridTemplateColumns', `repeat(${cols}, 1fr)`);
    set(this.root, 'gridAutoRows', `${th}px`);
    set(this.root, 'gap', `${gap}px`);
    if (this.root.childElementCount !== ts.length)
      this.root.replaceChildren(...ts.map(() => h('div', 'tile', h('i', 'fill'), h('i', 'bar'), h('div', 'no'), h('div', 'label'))));
    // the current tile, sliding between whole numbers once the grid is in
    const on = step(t, p.activeAt ?? 0.6, 0.45, MECH);
    const act = p.active ?? 0;
    ts.forEach(([no, label], i) => {
      const e = this.root!.children[i] as HTMLElement;
      const [fill, bar, n, l] = [...e.children] as HTMLElement[];
      const kin = step(t, i * 0.038, 0.32, SNAP);
      set(e, 'opacity', clamp(kin * 1.6).toFixed(3));
      set(e, 'transform', `translateY(${((1 - kin) * 10 * u).toFixed(2)}px)`);
      set(e, 'background', c.chip);
      set(e, 'clipPath', cut(tw, th, { br: 12 * u }));
      const k = clamp(1 - Math.abs(act - i)) * on;
      set(fill!, 'background', c.signal);
      set(fill!, 'transform', `scaleX(${k.toFixed(4)})`);
      set(fill!, 'transformOrigin', act >= i ? '0 0' : '100% 0');
      set(bar!, 'width', `${(5 * u).toFixed(2)}px`);
      set(bar!, 'background', c.ink);
      set(bar!, 'transform', `scaleY(${k.toFixed(4)})`);
      text(n!, no ?? '');
      set(n!, 'left', `${(14 * u).toFixed(2)}px`);
      set(n!, 'top', `${(14 * u).toFixed(2)}px`);
      set(n!, 'fontSize', font(ctx, 'label', th / 160));
      set(n!, 'padding', `${(2 * u).toFixed(2)}px ${(8 * u).toFixed(2)}px ${(2 * u).toFixed(2)}px ${(6 * u).toFixed(2)}px`);
      set(n!, 'background', c.tagBg);
      set(n!, 'color', c.tagFg);
      text(l!, label ?? '');
      set(l!, 'left', `${(14 * u).toFixed(2)}px`);
      set(l!, 'bottom', `${(16 * u).toFixed(2)}px`);
      set(l!, 'fontSize', font(ctx, 'body', th / 160));
      set(l!, 'color', k > 0.5 ? c.onSignal : c.ink);
    });
    const root = this.root;
    set(root, 'position', 'absolute');
    exitStyle(root, t, ctx, p.exit);
  }
}
