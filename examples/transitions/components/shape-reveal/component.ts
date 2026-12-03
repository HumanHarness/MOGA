// <shape-reveal>: an M3 Expressive shape (a cookie, a clover, a burst) grows from a point and turns as it swells
// until it fills the frame; the cut happens under it, then a hole opens in it from the same point, in another shape,
// morphing toward a circle as it grows, and the new shot shows through. With shape and hole both `circle` it is an
// iris in and out.
import { COVER, REVEAL, attr, baseCss, clamp, h, mix, paletteOf, phase, roleVar, set, svg, type Ctx } from './cover.ts';

type Shape = 'circle' | 'cookie' | 'clover' | 'burst' | 'flower';
type Props = { shape: Shape; hole: Shape; x: number; y: number; palette: string; spin: number; hold: number; progress: number };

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

export default class ShapeReveal extends HTMLElement {
  private p?: { root: SVGElement; cover: SVGElement; edge: SVGElement };

  build() {
    const root = svg('svg', { preserveAspectRatio: 'none' });
    // the cover is one path: the shape on the way in, the frame with a hole in it on the way out (even-odd fill)
    const edge = svg('path', { 'fill-rule': 'evenodd' });
    const cover = svg('path', { 'fill-rule': 'evenodd' });
    root.append(edge, cover);
    this.replaceChildren(h('style', '', baseCss('shape-reveal') + `shape-reveal svg { width: 100%; height: 100%; }`), root);
    this.p = { root, cover, edge };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const { root, cover, edge } = this.p!;
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    attr(root, 'viewBox', `0 0 ${W} ${H}`);
    const [main, rim] = paletteOf(p.palette);
    const cx = clamp(p.x ?? 0.5) * W;
    const cy = clamp(p.y ?? 0.5) * H;
    // far enough to cover the farthest corner even at a lobe's waist
    const far = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) / 0.7;
    const { cover: ci, reveal: ro } = phase(t, ctx.duration, p.hold ?? 0.06, p.progress ?? -1);
    const spin = ((p.spin ?? 90) * Math.PI) / 180;
    const frame = `M0 0H${W}V${H}H0Z`;
    if (ro <= 0) {
      // in: the shape swells (a quarter turn as it grows), a rim of the second colour leading it by a few percent
      const g = ctx.ease(COVER, ci, 1);
      const r = far * g;
      attr(cover, 'd', g > 0 ? shapePath(p.shape, g * g, cx, cy, r, spin * g) : '');
      attr(edge, 'd', g > 0 && g < 1 ? shapePath(p.shape, g * g, cx, cy, r * 1.06 + 12, spin * g - 0.04) : '');
    } else {
      // out: a hole in the other shape opens from the same point, rounding into a circle as it grows; a rim of the
      // second colour trails just inside the cover's edge
      const g = ctx.ease(REVEAL, ro, 1);
      const r = far * g;
      const hole = g > 0 ? shapePath(p.hole, g, cx, cy, r, -spin * (1 - g)) : '';
      attr(cover, 'd', g < 1 ? frame + hole : '');
      attr(edge, 'd', g > 0 && g < 1 ? frame + shapePath(p.hole, g, cx, cy, r * 0.94 - 12, -spin * (1 - g) + 0.04) : '');
    }
    set(cover, 'fill', roleVar(main!));
    set(edge, 'fill', roleVar(rim!));
  }
}
