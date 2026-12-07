// <km-snap>: the one shape that carries a cut. It leaves as an exact picture of the element it lifts off (a) and lands
// as an exact picture of the element it becomes (b); in between its box, corners and picture change together, so the
// cut reads as one element changing shape. The pictures fill the box as it changes (cover), and b shows through a
// as mix goes 0 → 1.
import { BASE, clamp, h, set, type Ctx } from './km.ts';

type Props = { a: string; b: string; mix: number; radius: number; fill: string };

export default class KmSnap extends HTMLElement {
  private r?: { box: HTMLElement; a: HTMLImageElement; b: HTMLImageElement; sa: string; sb: string };
  renderAt(_t: number, p: Props, _ctx: Ctx) {
    if (!this.r) {
      const a = h('img', 'im') as HTMLImageElement;
      const b = h('img', 'im') as HTMLImageElement;
      const box = h('div', 'box', b as unknown as HTMLElement, a as unknown as HTMLElement);
      this.replaceChildren(
        h(
          'style',
          '',
          BASE('km-snap') +
            'km-snap .box { position: absolute; inset: 0; overflow: hidden; } km-snap .im { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }',
        ),
        box,
      );
      this.r = { box, a, b, sa: '', sb: '' };
    }
    const r = this.r;
    if (r.sa !== p.a) {
      r.a.src = p.a;
      r.sa = p.a;
    }
    if (r.sb !== p.b) {
      r.b.src = p.b;
      r.sb = p.b;
    }
    set(r.box, 'border-radius', `${Math.max(0, p.radius || 0).toFixed(2)}px`);
    set(r.box, 'background', p.fill || '#ffffff');
    set(r.a as unknown as HTMLElement, 'opacity', (1 - clamp(p.mix)).toFixed(3));
  }
}
