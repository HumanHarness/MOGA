// <km-pains>: what goes wrong today, as a list: each row a red badge whose icon acts the pain out, a bold line and a
// faint one. Rows arrive on the beat (at + i × gap): the badge springs in, the text rises, then the icon keeps acting.
import { BASE, C, clamp, h, ramp, set, spring, svg, text, type Ctx } from './km.ts';

type Item = { icon: string; title: string; sub: string };
type Props = { items: Item[]; at: number; gap: number; size: number };

const ICONS: Record<string, string> = {
  // a target, and a pointer that keeps landing beside it
  miss: `<svg viewBox="0 0 48 48"><circle cx="20" cy="20" r="9" fill="none" stroke="currentColor" stroke-width="3.2"/><circle cx="20" cy="20" r="2.6" fill="currentColor"/>
    <g class="p"><path d="M27 27 L27 43 L31 39 L34.5 46 L37.5 44.6 L34 37.6 L39.5 37.6 Z" fill="currentColor" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></g></svg>`,
  // a keyboard whose keys flash, one wrong (red) and the rest pale
  keys: `<svg viewBox="0 0 48 48"><rect x="5" y="13" width="38" height="24" rx="5" fill="none" stroke="currentColor" stroke-width="3.2"/>
    <rect class="k k0" x="11" y="19" width="5" height="4.5" rx="1.2"/><rect class="k k1" x="18.5" y="19" width="5" height="4.5" rx="1.2"/>
    <rect class="k k2" x="26" y="19" width="5" height="4.5" rx="1.2"/><rect class="k k3" x="33" y="19" width="5" height="4.5" rx="1.2"/>
    <rect x="15" y="27.5" width="18" height="4" rx="1.2" fill="currentColor"/></svg>`,
  // a key, crossed out by a stroke that draws itself
  nokey: `<svg viewBox="0 0 48 48"><circle cx="16" cy="24" r="7.5" fill="none" stroke="currentColor" stroke-width="3.2"/>
    <path d="M23.5 24 H40 M34 24 V30 M39 24 V28.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>
    <path class="x" d="M9 39 L39 9" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" pathLength="1"/></svg>`,
  // a code bubble hopping between two phones
  code: `<svg viewBox="0 0 48 48"><rect x="4" y="12" width="15" height="28" rx="3.5" fill="none" stroke="currentColor" stroke-width="3"/>
    <rect x="29" y="12" width="15" height="28" rx="3.5" fill="none" stroke="currentColor" stroke-width="3"/>
    <g class="b"><rect x="13" y="3" width="22" height="11" rx="5.5" fill="currentColor"/><circle cx="18.5" cy="8.5" r="1.7" fill="#fff"/><circle cx="24" cy="8.5" r="1.7" fill="#fff"/><circle cx="29.5" cy="8.5" r="1.7" fill="#fff"/></g></svg>`,
};

export default class KmPains extends HTMLElement {
  private rows: { row: HTMLElement; badge: HTMLElement; icon: SVGSVGElement; title: HTMLElement; sub: HTMLElement; kind: string }[] = [];
  private key = '';
  build(items: Item[]) {
    const list = h('div', 'list');
    this.rows = items.map((it) => {
      const icon = svg(ICONS[it.icon] ?? ICONS.miss, 'ic');
      const badge = h('div', 'badge', icon);
      const title = h('div', 'title');
      const sub = h('div', 'sub');
      const row = h('div', 'row', badge, h('div', 'words', title, sub));
      list.append(row);
      return { row, badge, icon, title, sub, kind: it.icon };
    });
    this.replaceChildren(
      h(
        'style',
        '',
        BASE('km-pains') +
          `
        km-pains .list { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; }
        km-pains .row { display: flex; align-items: center; }
        km-pains .badge { flex: none; border-radius: 50%; background: #ffe8e6; color: ${C.red}; display: grid; place-items: center; }
        km-pains .ic { width: 58%; height: 58%; overflow: visible; }
        km-pains .ic .k { fill: currentColor; opacity: .3; }
        km-pains .title { color: ${C.ink}; font-weight: 700; letter-spacing: -0.01em; white-space: nowrap; }
        km-pains .sub { color: ${C.mute}; font-weight: 500; white-space: nowrap; }
      `,
      ),
      list,
    );
  }
  renderAt(t: number, p: Props, _ctx: Ctx) {
    const items = p.items ?? [];
    const key = items.map((i) => i.icon).join();
    if (key !== this.key) {
      this.build(items);
      this.key = key;
    }
    const s = p.size;
    const bs = s * 1.9;
    this.rows.forEach((r, i) => {
      const it = items[i];
      text(r.title, it.title);
      text(r.sub, it.sub);
      const a = p.at + i * p.gap;
      set(r.row, 'margin', `${(s * 0.42).toFixed(1)}px 0`);
      set(r.badge, 'width', `${bs.toFixed(1)}px`);
      set(r.badge, 'height', `${bs.toFixed(1)}px`);
      set(r.badge, 'margin-right', `${(s * 0.6).toFixed(1)}px`);
      set(r.title, 'font-size', `${s}px`);
      set(r.title, 'line-height', '1.25');
      set(r.sub, 'font-size', `${(s * 0.56).toFixed(1)}px`);
      set(r.sub, 'margin-top', `${(s * 0.12).toFixed(1)}px`);
      // the badge springs in; the words rise a beat-fraction later
      const k = clamp(spring(t - a, 0.5, 0.3), 0, 1.15);
      set(r.badge, 'transform', `scale(${k.toFixed(4)})`);
      set(r.badge, 'opacity', clamp((t - a) / 0.08).toFixed(3));
      const w = ramp(t, a + 0.08, 0.5);
      const words = r.row.children[1] as HTMLElement;
      set(words, 'opacity', w.toFixed(3));
      set(words, 'transform', `translateY(${((1 - w) * s * 0.4).toFixed(2)}px)`);
      this.act(r.kind, r.icon, t - a - 0.3);
    });
  }
  /** the icon acting its pain out, `u` seconds after it settled */
  private act(kind: string, icon: SVGSVGElement, u: number) {
    const v = Math.max(0, u);
    if (kind === 'miss') {
      // the pointer reaches for the target and lands beside it, again and again
      const c = (v % 1.1) / 1.1;
      const reach = c < 0.45 ? Math.sin((c / 0.45) * Math.PI) : 0;
      const g = icon.querySelector('.p') as SVGGElement;
      g.setAttribute('transform', `translate(${(-4 * reach).toFixed(2)} ${(-4 * reach).toFixed(2)})`);
    } else if (kind === 'keys') {
      // keys light in turn; one of them is the wrong one and flashes red
      const ks = icon.querySelectorAll('.k');
      const on = u < 0 ? -1 : Math.floor(v / 0.16) % 6;
      ks.forEach((k, j) => {
        (k as SVGElement).style.opacity = j === on ? '1' : '.3';
      });
      icon.style.transform = on === 2 ? 'translateX(1.5px)' : on === 3 ? 'translateX(-1.5px)' : '';
    } else if (kind === 'nokey') {
      const x = icon.querySelector('.x') as SVGPathElement;
      const d = clamp(v / 0.35);
      x.style.strokeDasharray = '1';
      x.style.strokeDashoffset = (1 - (u < 0 ? 0 : d)).toFixed(3);
    } else if (kind === 'code') {
      // the code hops from one phone to the other and back
      const c = (v % 1.2) / 1.2;
      const side = c < 0.5 ? -1 : 1;
      const k = clamp(((c < 0.5 ? c : c - 0.5) - 0.0) / 0.18);
      const e = k * k * (3 - 2 * k);
      const y = -Math.sin(e * Math.PI) * 5;
      (icon.querySelector('.b') as SVGGElement).setAttribute(
        'transform',
        `translate(${(side < 0 ? -12.5 + 25 * e : 12.5 - 25 * e).toFixed(2)} ${y.toFixed(2)})`,
      );
    }
  }
}
