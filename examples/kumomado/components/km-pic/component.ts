// <km-pic>: one of the drawn pages (pages.ts) filling its box: the whole desktop, or a page.
import { BASE, h, set, type Ctx } from './km.ts';
import { desktop, githubThumb, googleThumb, notionThumb, stripeThumb, xThumb } from './pages.ts';

type Props = { pic: string; radius: number };
const PICS: Record<string, string> = { desktop, github: githubThumb, stripe: stripeThumb, x: xThumb, notion: notionThumb, google: googleThumb };

export default class KmPic extends HTMLElement {
  private img?: HTMLImageElement;
  private pic = '';
  renderAt(_t: number, p: Props, _ctx: Ctx) {
    if (!this.img) {
      this.img = h('img', 'im') as HTMLImageElement;
      this.replaceChildren(
        h(
          'style',
          '',
          BASE('km-pic') +
            'km-pic .im { position: absolute; inset: 0; width: 100%; height: 100%; display: block; box-shadow: 0 0 0 1px #e3e4ec, 0 18px 40px -18px rgba(30,30,60,.18); }',
        ),
        this.img as unknown as HTMLElement,
      );
    }
    if (this.pic !== p.pic) {
      this.img.src = PICS[p.pic] ?? desktop;
      this.pic = p.pic;
    }
    set(this.img as unknown as HTMLElement, 'border-radius', `${p.radius || 0}px`);
  }
}
