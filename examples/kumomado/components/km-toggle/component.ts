// <km-toggle>: kumomado's 使用我的网络, drawn as a settings card: one row per browser, each switch turning on in turn
// (from `at`, `gap` apart), its line changing from the data centre's IP to the phone's own.
import { BASE, C, clamp, h, mix, set, spring, text, type Ctx } from './km.ts';

type Props = { title: string; rows: string[]; at: number; gap: number; off: string; on: string };

export default class KmToggle extends HTMLElement {
  private rows: { el: HTMLElement; name: HTMLElement; sub: HTMLElement; sw: HTMLElement; knob: HTMLElement; tag: HTMLElement }[] = [];
  private card?: HTMLElement;
  private head?: HTMLElement;
  build(n: number) {
    this.head = h('div', 'head');
    this.card = h('div', 'card', this.head);
    this.rows = [];
    for (let i = 0; i < n; i++) {
      const name = h('div', 'name'),
        sub = h('div', 'sub'),
        tag = h('span', 'tag', '已开启');
      const knob = h('span', 'knob');
      const sw = h('span', 'sw', knob);
      const el = h('div', 'row', h('span', 'ic'), h('div', 'txt', h('div', 'l1', name, tag), sub), sw);
      this.rows.push({ el, name, sub, sw, knob, tag });
      this.card.append(el);
    }
    this.replaceChildren(
      h(
        'style',
        '',
        BASE('km-toggle') +
          `
        km-toggle .card { position: absolute; inset: 0; border-radius: 28px; background: ${C.card}; box-shadow: 0 0 0 1px rgba(255,255,255,.08), 0 40px 90px -30px rgba(0,0,0,.9);
          padding: 26px 30px; display: flex; flex-direction: column; justify-content: center; }
        km-toggle .head { font-size: 26px; font-weight: 700; color: ${C.mute}; margin-bottom: 14px; }
        km-toggle .row { display: flex; align-items: center; gap: 18px; padding: 18px 0; border-top: 1px solid ${C.line}; }
        km-toggle .row:first-of-type { border-top: 0; }
        km-toggle .ic { width: 52px; height: 52px; border-radius: 14px; background: ${C.card2}; flex: none; box-shadow: inset 0 0 0 1px rgba(255,255,255,.06); }
        km-toggle .txt { flex: 1; }
        km-toggle .l1 { display: flex; align-items: center; gap: 12px; }
        km-toggle .name { font-size: 30px; font-weight: 700; }
        km-toggle .tag { font-size: 24px; font-weight: 700; color: ${C.green}; }
        km-toggle .sub { font-size: 24px; margin-top: 4px; }
        km-toggle .sw { position: relative; width: 84px; height: 50px; border-radius: 25px; flex: none; }
        km-toggle .knob { position: absolute; top: 4px; left: 4px; width: 42px; height: 42px; border-radius: 50%; background: #fff; box-shadow: 0 3px 8px rgba(0,0,0,.35); }
      `,
      ),
      this.card,
    );
  }
  renderAt(t: number, p: Props, _ctx: Ctx) {
    const rows = p.rows ?? [];
    if (!this.card || this.rows.length !== rows.length) this.build(rows.length);
    text(this.head!, p.title ?? '');
    this.rows.forEach((r, i) => {
      text(r.name, rows[i]);
      const a = p.at + i * p.gap;
      const k = clamp(spring(t - a, 0.45, 0.15), 0, 1.08);
      const on = t >= a;
      set(r.knob, 'transform', `translateX(${mix(0, 34, k).toFixed(1)}px)`);
      set(r.sw, 'background', on ? C.green : '#3a3a40');
      text(r.sub, on ? p.on : p.off);
      set(r.sub, 'color', on ? C.ink : C.mute);
      set(r.tag, 'opacity', clamp((t - a - 0.1) / 0.2).toFixed(3));
    });
  }
}
