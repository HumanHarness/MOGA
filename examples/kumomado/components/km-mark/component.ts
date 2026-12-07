// <km-mark>: the kumomado mark alone, filling its box, flat.
import { BASE, MARK, h, svg, type Ctx } from './km.ts';

export default class KmMark extends HTMLElement {
  private done = false;
  renderAt(_t: number, _p: Record<string, never>, _ctx: Ctx) {
    if (this.done) return;
    this.replaceChildren(
      h('style', '', BASE('km-mark') + 'km-mark svg { position: absolute; inset: 0; width: 100%; height: 100%; }'),
      svg(MARK) as unknown as HTMLElement,
    );
    this.done = true;
  }
}
