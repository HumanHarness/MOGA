// <km-mini>: a small browser window of an Agent's own: traffic lights, the address in a pill, and the page itself,
// drawn in detail (pages.ts). It pops out on a spring at `at`, tipped a little, and settles.
import { BASE, clamp, h, set, spring, type Ctx } from './km.ts';
import { githubThumb, googleThumb, notionThumb, stripeThumb, xThumb } from './pages.ts';

type Props = { site: string; page: string; at: number; dark: boolean };
const PAGES: Record<string, string> = { github: githubThumb, stripe: stripeThumb, x: xThumb, notion: notionThumb, google: googleThumb };

export default class KmMini extends HTMLElement {
  private p?: { win: HTMLElement; img: HTMLImageElement; site: HTMLElement; page: string };
  build() {
    const img = h('img', 'pg') as HTMLImageElement;
    const site = h('span', 'site');
    const bar = h('div', 'bar', h('i', 'l r'), h('i', 'l y'), h('i', 'l g'), h('div', 'addr', h('span', 'lock'), site));
    const win = h('div', 'win', bar, h('div', 'body', img as unknown as HTMLElement));
    this.replaceChildren(
      h(
        'style',
        '',
        BASE('km-mini') +
          `
        km-mini .win { position: absolute; inset: 0; border-radius: 16px; overflow: hidden; background: #fff; display: flex; flex-direction: column;
          box-shadow: 0 0 0 1px rgba(255,255,255,.12), 0 30px 60px -20px rgba(0,0,0,.8), 0 0 60px -10px rgba(109,71,254,.45); transform-origin: 50% 100%; }
        km-mini .bar { flex: none; height: 44px; background: #ececef; display: flex; align-items: center; gap: 7px; padding: 0 12px; }
        km-mini .l { width: 11px; height: 11px; border-radius: 50%; display: block; flex: none; }
        km-mini .r { background: #ff5f57; } km-mini .y { background: #febc2e; } km-mini .g { background: #28c840; }
        km-mini .addr { flex: 1; margin-left: 8px; height: 30px; border-radius: 8px; background: #fff; display: flex; align-items: center; justify-content: center; gap: 6px;
          font-size: 20px; font-weight: 500; color: #3c3c43; white-space: nowrap; }
        km-mini .lock { width: 9px; height: 8px; border-radius: 2px; background: #8e8e93; }
        km-mini .body { flex: 1; overflow: hidden; }
        km-mini .pg { width: 100%; height: 100%; object-fit: cover; object-position: top left; display: block; }
      `,
      ),
      win,
    );
    this.p = { win, img, site, page: '' };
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
  }
}
