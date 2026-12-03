// <shape-reveal>: an M3 Expressive shape (a cookie, a clover, a burst) grows from a point and turns as it swells
// until it fills the frame; the cut happens under it, then a hole opens in it from the same point, in another shape,
// morphing toward a circle as it grows, and the new shot shows through. With shape and hole both `circle` it is an
// iris in and out.
import { COVER, REVEAL, attr, baseCss, clamp, h, mix, motionBlur, paletteOf, phase, roleVar, set, shutterOf, svg, type Ctx } from './cover.ts';

type Shape = 'circle' | 'cookie' | 'clover' | 'burst' | 'flower';
type Props = { shape: Shape; hole: Shape; x: number; y: number; palette: string; spin: number; shutter: number; hold: number; progress: number };

/** A shape's radius at angle a (radians), as a fraction of its outer radius: lobes for cookies and clovers, sharp
 * points for a burst, petals for a flower. */
export function radiusAt(shape: Shape, a: number): number {
  switch (shape) {
    case 'cookie':
      return 0.9 + 0.1 * Math.cos(9 * a);
    case 'clover':
      return 0.72 + 0.28 * Math.abs(Math.cos(2 * a));
    case 'burst':
      return 0.8 + 0.2 * Math.pow(Math.abs(Math.cos(6 * a)), 3) * 2 - 0.2;
    case 'flower':
      return 0.78 + 0.22 * Math.cos(6 * a);
    default:
      return 1;
  }
}

/** The SVG path of a shape blended k of the way toward a circle, centred on (cx, cy) with outer radius r, turned by
 * `turn` radians: sampled at 144 angles so any two shapes morph point for point. */
export function shapePath(shape: Shape, k: number, cx: number, cy: number, r: number, turn: number): string {
  const N = 144;
  let d = '';
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const rr = r * mix(radiusAt(shape, a), 1, clamp(k));
    const x = cx + rr * Math.cos(a + turn);
    const y = cy + rr * Math.sin(a + turn);
    d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return d + 'Z';
}

/** The two layers' share of a phase: each takes 78 % of it, the under layer (the second colour) leading on the way in
 * and trailing on the way out, so a band of it shows round the edge like the shapes of the MOGA film. */
export function layerPhase(q: number, layer: 0 | 1, leads: boolean): number {
  const own = 0.78;
  const first = leads ? layer === 1 : layer === 0;
  return clamp((q - (first ? 0 : 1 - own)) / own);
}

export default class ShapeReveal extends HTMLElement {
  private p?: { root: SVGElement; layers: SVGElement[]; blur: ReturnType<typeof motionBlur> };

  build() {
    const root = svg('svg', { preserveAspectRatio: 'none' });
    // each layer is one path: the shape on the way in, the frame with a hole in it on the way out (even-odd fill);
    // layers[0] is on top (the main colour), layers[1] under it (the second colour)
    const layers = [svg('path', { 'fill-rule': 'evenodd' }), svg('path', { 'fill-rule': 'evenodd' })];
    root.append(layers[1]!, layers[0]!);
    this.replaceChildren(h('style', '', baseCss('shape-reveal') + `shape-reveal svg { width: 100%; height: 100%; overflow: visible; }`), root);
    this.p = { root, layers, blur: motionBlur(this) };
  }

  /** Layer `i`'s outline at time t: whether it is the cover or the hole, its growth 0 → 1 and its turn. */
  private pose(t: number, i: 0 | 1, p: Props, ctx: Ctx): { hole: boolean; g: number; turn: number } {
    const { cover, reveal } = phase(t, ctx.duration, p.hold ?? 0.04, p.progress ?? -1);
    const spin = ((p.spin ?? 90) * Math.PI) / 180;
    // the under layer starts a little ahead on the way in and opens a little behind on the way out
    if (reveal <= 0) {
      const g = ctx.ease(COVER, layerPhase(cover, i, true), 1);
      return { hole: false, g, turn: spin * (g - 1) * (i ? -1 : 1) };
    }
    const g = ctx.ease(REVEAL, layerPhase(reveal, i, false), 1);
    return { hole: true, g, turn: -spin * g * (i ? -1 : 1) };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const { root, layers, blur } = this.p!;
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    attr(root, 'viewBox', `0 0 ${W} ${H}`);
    const colours = paletteOf(p.palette);
    const cx = clamp(p.x ?? 0.5) * W;
    const cy = clamp(p.y ?? 0.5) * H;
    // far enough to cover the farthest corner even at a lobe's waist
    const far = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) / 0.7;
    // the frame reaches past the edges, so a blurred cover never shows a soft border
    const pad = 0.2 * W;
    const frame = `M${-pad} ${-pad}H${W + pad}V${H + pad}H${-pad}Z`;
    const open = shutterOf(p.shutter, ctx.fps, p.progress ?? -1);
    ([0, 1] as const).forEach((i) => {
      const { hole, g, turn } = this.pose(t, i, p, ctx);
      const shape = hole ? p.hole : p.shape;
      // a cover grows from a point, morphing toward a circle as it fills; a hole starts in its shape and rounds out
      const d = hole
        ? g < 1
          ? frame + (g > 0 ? shapePath(shape, g, cx, cy, far * g, turn) : '')
          : ''
        : g > 0
          ? shapePath(shape, g * g, cx, cy, far * g, turn)
          : '';
      attr(layers[i]!, 'd', d);
      set(layers[i]!, 'fill', roleVar(colours[i]!));
      // a growing edge smears outward: blur by how far the edge moved while the shutter was open (round, as a zoom)
      const before = open ? this.pose(t - open, i, p, ctx) : null;
      const moved = before && before.hole === hole ? Math.abs(g - before.g) * far + Math.abs(turn - before.turn) * far * 0.15 : 0;
      // a zoom smears only the edge, so a third of the round blur a slide that far would get
      blur.smear(layers[i]!, Math.min(moved * 0.35, 48), Math.min(moved * 0.35, 48));
    });
  }
}
