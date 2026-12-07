// <km-mini>: a small browser window of an Agent's own: traffic lights, the address in a pill, and the page itself,
// drawn in detail (pages.ts). It pops out on a spring at `at`, tipped a little, and settles. At outAt it is signed
// out: a sign-in page wipes down over the page and a red 已登出 pops on it.
import { BASE, clamp, h, set, spring, type Ctx } from './km.ts';
import { githubThumb, googleThumb, notionThumb, stripeThumb, xThumb } from './pages.ts';

type Props = { site: string; page: string; at: number; dark: boolean; outAt: number };
const PAGES: Record<string, string> = { github: githubThumb, stripe: stripeThumb, x: xThumb, notion: notionThumb, google: googleThumb };

export default class KmMini extends HTMLElement {
  private p?: { win: HTMLElement; img: HTMLImageElement; site: HTMLElement; page: string; veil: HTMLElement; tag: HTMLElement };
  build() {
    const img = h('img', 'pg') as HTMLImageElement;
    const site = h('span', 'site');
    const bar = h('div', 'bar', h('i', 'l r'), h('i', 'l y'), h('i', 'l g'), h('div', 'addr', h('span', 'lock'), site));
    const tag = h('span', 'tag', '已登出');
    const veil = h('div', 'veil', h('i', 'av'), h('i', 'fl'), h('i', 'fl'), h('i', 'bt'), tag);
    const win = h('div', 'win', bar, h('div', 'body', img as unknown as HTMLElement, veil));
    this.replaceChildren(
      h(
        'style',
        '',
        BASE('km-mini') +
          `
        km-mini .win { position: absolute; inset: 0; border-radius: 16px; overflow: hidden; background: #fff; display: flex; flex-direction: column;
          box-shadow: 0 0 0 1.5px #e3e4ec, 0 16px 36px -16px rgba(30,30,60,.18); transform-origin: 50% 100%; }
        km-mini .bar { flex: none; height: 44px; background: #ececef; display: flex; align-items: center; gap: 7px; padding: 0 12px; }
        km-mini .l { width: 11px; height: 11px; border-radius: 50%; display: block; flex: none; }
        km-mini .r { background: #ff5f57; } km-mini .y { background: #febc2e; } km-mini .g { background: #28c840; }
        km-mini .addr { flex: 1; margin-left: 8px; height: 30px; border-radius: 8px; background: #fff; display: flex; align-items: center; justify-content: center; gap: 6px;
          font-size: 20px; font-weight: 500; color: #3c3c43; white-space: nowrap; }
        km-mini .lock { width: 9px; height: 8px; border-radius: 2px; background: #8e8e93; }
        km-mini .body { position: relative; flex: 1; overflow: hidden; }
        km-mini .veil { position: absolute; left: 0; right: 0; top: 0; bottom: 0; background: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 9px; }
        km-mini .veil i { display: block; border-radius: 6px; }
        km-mini .av { width: 30px; height: 30px; border-radius: 50% !important; background: #e3e4ec; }
        km-mini .fl { width: 58%; height: 16px; background: #f1f2f7; box-shadow: inset 0 0 0 1.5px #e3e4ec; }
        km-mini .bt { width: 58%; height: 18px; background: #2ea043; }
        km-mini .tag { position: absolute; right: 10px; top: 10px; padding: 2px 10px; border-radius: 999px; background: #ff453a; color: #fff; font-size: 20px; font-weight: 700; }
        km-mini .pg { width: 100%; height: 100%; object-fit: cover; object-position: top left; display: block; }
      `,
      ),
      win,
    );
    this.p = { win, img, site, page: '', veil, tag };
  }
  renderAt(t: number, p: Props, _ctx: Ctx) {
    if (!this.p) this.build();
    const P = this.p!;
    if (P.page !== p.page) {
      P.img.src = PAGES[p.page] ?? githubThumb;
      P.page = p.page;
    }
    P.site.textContent = p.site;
    const g = clamp(spring(t - p.at, 0.65, 0.22), 0, 1.15);
    set(P.win, 'transform', `scale(${g.toFixed(4)}) rotate(${((1 - Math.min(1, g)) * -8).toFixed(2)}deg)`);
    set(P.win, 'opacity', clamp((t - p.at) / 0.12).toFixed(3));
    const o = p.outAt > 0 ? clamp((t - p.outAt) / 0.3) : 0;
    const e = 1 - Math.pow(1 - o, 3);
    set(P.veil, 'clip-path', `inset(0 0 ${((1 - e) * 100).toFixed(1)}% 0)`);
    set(P.veil, 'visibility', o > 0 ? 'visible' : 'hidden');
    const tg = p.outAt > 0 ? clamp(spring(t - p.outAt - 0.25, 0.5, 0.3), 0, 1.2) : 0;
    set(P.tag, 'transform', `scale(${tg.toFixed(3)})`);
  }
}
