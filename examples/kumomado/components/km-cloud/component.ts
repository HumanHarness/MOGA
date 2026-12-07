// <km-cloud>: a flat cloud, one colour, no outline or shading, filling the width of its box and sitting on its bottom
// edge. Three shapes, so a sky of them doesn't repeat.
import { BASE, h, set, type Ctx } from './km.ts';

type Props = { fill: string; shape: number };

// each shape: bumps (cx, cy, r) on a 200 × 92 box, over a rounded base from x 10 to 190
const SHAPES: [number, number, number][][] = [
  [
    [44, 66, 26],
    [82, 46, 34],
    [124, 38, 38],
    [160, 62, 28],
  ],
  [
    [40, 64, 28],
    [92, 40, 40],
    [146, 54, 32],
  ],
  [
    [34, 70, 20],
    [66, 54, 28],
    [108, 34, 34],
    [146, 48, 28],
    [174, 70, 18],
  ],
];

const path = (bumps: [number, number, number][]) =>
  bumps.map(([cx, cy, r]) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`).join('') +
  'M28 56H172a18 18 0 0 1 0 36H28a18 18 0 0 1 0 -36Z';

export default class KmCloud extends HTMLElement {
  private body?: SVGPathElement;
  private shape = -1;
  renderAt(_t: number, p: Props, _ctx: Ctx) {
    if (!this.body) {
      const wrap = h('div', 'c');
      wrap.innerHTML = '<svg viewBox="0 0 200 92" preserveAspectRatio="none"><path/></svg>';
      this.replaceChildren(h('style', '', BASE('km-cloud') + 'km-cloud svg { position: absolute; inset: 0; width: 100%; height: 100%; }'), wrap);
      this.body = wrap.querySelector('path')!;
    }
    const k = Math.abs(Math.round(Number(p.shape) || 0)) % SHAPES.length;
    if (k !== this.shape) {
      this.body.setAttribute('d', path(SHAPES[k]));
      this.shape = k;
    }
    set(this.body as unknown as HTMLElement, 'fill', p.fill || '#ffffff');
  }
}
