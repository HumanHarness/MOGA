// <expressive-shape>: one of the M3 Expressive shapes, morphing through a list of them. `step` says where it is: 0 is
// the first shape, 1 the second, 1.4 forty percent of the way from the second to the third, and a spring keyframed on
// `step` swings it a little past each shape and back. `turn` turns it a quarter per step, so each morph also spins.
import { shapePath } from './shapes.ts';

type Props = { shapes: string[]; step: number; turn: number; color: string; scale: number };

export default class ExpressiveShape extends HTMLElement {
  private path?: SVGPathElement;

  renderAt(t: number, p: Props, ctx: { width: number; height: number }) {
    if (!this.path) {
      const svg = (
        <svg style={{ display: 'block', width: '100%', height: '100%', overflow: 'visible' }}>
          <path ref={(e: SVGPathElement) => (this.path = e)} />
        </svg>
      ) as SVGSVGElement;
      this.append(svg);
    }
    const last = Math.max(0, p.shapes.length - 1);
    const i = Math.max(0, Math.min(last - 1, Math.floor(p.step)));
    const from = p.shapes[i] ?? 'circle',
      to = p.shapes[Math.min(last, i + 1)] ?? from;
    const w = ctx.width * p.scale,
      h = ctx.height * p.scale;
    this.path.setAttribute('transform', `translate(${(ctx.width - w) / 2} ${(ctx.height - h) / 2})`);
    this.path.setAttribute('d', shapePath(from, to, p.step - i, w, h, p.turn * p.step));
    this.path.setAttribute('fill', p.color);
  }
}
