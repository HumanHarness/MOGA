// <shape-beat>: an M3 Expressive shape that morphs through M3's shapes on a beat, each morph on the expressive spatial
// spring (so it swings a little past and settles), turning a quarter more each time, its colour changing on the effects
// spring; a caption types under it. Drawn from its own copy of the shapes (shapes.ts, as <expressive-shape> has), so
// every frame is exact and it needs nothing from the project.
import { shapePath } from './shapes.ts';

type Props = { shapes: string[]; beat: number; start: number; caption: string };
type Ctx = {
  ease: (ease: string, s: number) => number;
  tween: (a: unknown, b: unknown, ease: string, s: number) => string;
  token: (name: string) => string;
};
const SPATIAL = '{md.sys.motion.spring.expressive.spatial.default}';
const EFFECTS = '{md.sys.motion.spring.expressive.effects.slow}';
const COLORS = ['md.sys.color.primary', 'md.sys.color.tertiary'];
const SIZE = 360;

export default class ShapeBeat extends HTMLElement {
  private svg?: SVGSVGElement;
  private path?: SVGPathElement;
  private caption?: HTMLElement;

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.path)
      this.append(
        <style>{`
          shape-beat { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 56px; }
          shape-beat svg { display: block; overflow: visible; }
          shape-beat .caption { font: 500 56px/1.2 var(--md-sys-typescale-headline-large-font); color: var(--md-sys-color-on-surface); min-height: 1.2em; }
        `}</style>,
        <svg ref={(e: SVGSVGElement) => (this.svg = e)} width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
          <path ref={(e: SVGPathElement) => (this.path = e)} />
        </svg>,
        <div class="caption" ref={(e: HTMLElement) => (this.caption = e)} />,
      );
    const s = t - p.start;
    const n = p.shapes.length;
    // which morph is playing: beat i goes from shapes[i] to shapes[i + 1]
    const i = Math.max(0, Math.min(n - 2, Math.floor(s / p.beat)));
    const m = Math.max(0, ctx.ease(SPATIAL, s - i * p.beat));
    const color = ctx.tween(ctx.token(COLORS[i % 2]!), ctx.token(COLORS[(i + 1) % 2]!), EFFECTS, s - i * p.beat);
    const enter = ctx.ease(SPATIAL, s + 0.25);
    this.svg!.style.transform = `scale(${Math.max(0, enter)})`;
    const from = p.shapes[i] ?? 'circle';
    const to = p.shapes[Math.min(n - 1, i + 1)] ?? from;
    this.path!.setAttribute('d', shapePath(from, to, m, SIZE, SIZE, 90 * (i + m)));
    this.path!.setAttribute('fill', color);
    // the caption types at 18 characters a second once the shape is in
    const chars = Math.max(0, Math.floor((s - 0.3) * 18));
    this.caption!.textContent = p.caption.slice(0, chars);
  }
}
