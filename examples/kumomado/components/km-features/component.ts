// <km-features>: a short list of features on the left of the frame, the one being shown bright and the rest faint, as
// launch films walk through what a product does. Keyframe attr:active (0, 1, 2…) to move along it; between two values
// the brightness crosses over.
import { BASE, C, clamp, h, set, text, type Ctx } from './km.ts';

type Props = { items: string[]; active: number; size: number; kicker: string };

export default class KmFeatures extends HTMLElement {
  private lines: HTMLElement[] = [];
  private list?: HTMLElement;
  private kick?: HTMLElement;
  build(n: number) {
    this.kick = h('div', 'kick');
    this.list = h('div', 'list', this.kick);
    this.lines = [];
    for (let i = 0; i < n; i++) {
      const l = h('div', 'item');
      this.lines.push(l);
      this.list.append(l);
    }
    this.replaceChildren(
      h(
        'style',
        '',
        BASE('km-features') +
          `
        km-features .list { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; }
        km-features .kick { color: ${C.purple2}; font-weight: 700; }
        km-features .item { font-weight: 700; letter-spacing: -0.02em; white-space: nowrap; }
      `,
      ),
      this.list,
    );
  }
  renderAt(t: number, p: Props, _ctx: Ctx) {
    const items = p.items ?? [];
    if (!this.list || this.lines.length !== items.length) this.build(items.length);
    text(this.kick!, p.kicker ?? '');
    set(this.kick!, 'font-size', `${(p.size * 0.42).toFixed(1)}px`);
    set(this.kick!, 'margin-bottom', `${(p.size * 0.45).toFixed(1)}px`);
    this.lines.forEach((l, i) => {
      text(l, items[i]);
      set(l, 'font-size', `${p.size}px`);
      set(l, 'line-height', '1.32');
      const near = 1 - clamp(Math.abs(p.active - i));
      set(l, 'color', near > 0.5 ? C.ink : C.ink);
      set(l, 'opacity', (0.22 + 0.78 * near).toFixed(3));
    });
  }
}
