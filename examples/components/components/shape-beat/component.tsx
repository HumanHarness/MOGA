// <shape-beat>: a kit <m3e-shape> that morphs through M3's shapes on a beat, each morph on the expressive spatial
// spring (so it swings a little past and settles), turning a quarter more each time, its colour changing on the effects
// spring; a caption types under it. The kit element is drawn on this frame by ctx.kit, so every frame is exact.
type Props = { shapes: string[]; beat: number; start: number; caption: string };
type Ctx = {
  ease: (ease: string, s: number) => number;
  tween: (a: unknown, b: unknown, ease: string, s: number) => string;
  token: (name: string) => string;
  kit: (el: HTMLElement, props: Record<string, unknown>) => void;
};
const SPATIAL = '{md.sys.motion.spring.expressive.spatial.default}';
const EFFECTS = '{md.sys.motion.spring.expressive.effects.slow}';
const COLORS = ['md.sys.color.primary', 'md.sys.color.tertiary'];

export default class ShapeBeat extends HTMLElement {
  private shape?: HTMLElement;
  private caption?: HTMLElement;

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.shape)
      this.append(
        <style>{`
          shape-beat { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 56px; }
          shape-beat .caption { font: 500 56px/1.2 var(--md-sys-typescale-headline-large-font); color: var(--md-sys-color-on-surface); min-height: 1.2em; }
        `}</style>,
        <m3e-shape ref={(e: HTMLElement) => (this.shape = e)} />,
        <div class="caption" ref={(e: HTMLElement) => (this.caption = e)} />,
      );
    const s = t - p.start;
    const n = p.shapes.length;
    // which morph is playing: beat i goes from shapes[i] to shapes[i + 1]
    const i = Math.max(0, Math.min(n - 2, Math.floor(s / p.beat)));
    const m = ctx.ease(SPATIAL, s - i * p.beat);
    const color = ctx.tween(ctx.token(COLORS[i % 2]), ctx.token(COLORS[(i + 1) % 2]), EFFECTS, s - i * p.beat);
    const enter = ctx.ease(SPATIAL, s + 0.25);
    this.shape!.style.transform = `scale(${Math.max(0, enter)})`;
    ctx.kit(this.shape!, { from: p.shapes[i], to: p.shapes[i + 1], morph: Math.max(0, m), rotation: 90 * (i + m), width: 360, height: 360, color });
    // the caption types at 18 characters a second once the shape is in
    const chars = Math.max(0, Math.floor((s - 0.3) * 18));
    this.caption!.textContent = p.caption.slice(0, chars);
  }
}
