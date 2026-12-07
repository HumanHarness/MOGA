// <km-cards>: each Agent's own cloud browser, scattered: small windows stuck on a sign-in page, each marked 已登出
// as on kumomado.com. They pop in one after another, drift a little, and can later fly together into the middle
// (into a phone) or all turn 已登录 at once.
import { BASE, C, clamp, h, inOut, mix, ramp, set, spring, text, type Ctx } from './km.ts';

type Props = { items: string[]; at: number; stagger: number; gather: number; signedAt: number; scale: number };

// where each window rests, as shares of the box, and its tilt
const SPOTS = [
  [0.2, 0.36, -7],
  [0.5, 0.27, 3],
  [0.8, 0.36, 6],
  [0.3, 0.7, 4],
  [0.7, 0.72, -5],
];

export default class KmCards extends HTMLElement {
  private cards: { el: HTMLElement; agent: HTMLElement; title: HTMLElement; badge: HTMLElement }[] = [];
  private root?: HTMLElement;
  build(n: number) {
    this.root = h('div', 'abs root');
    this.cards = [];
    for (let i = 0; i < n; i++) {
      const agent = h('span', 'agent');
      const badge = h('span', 'badge');
      const title = h('div', 'title');
      const el = h(
        'div',
        'card abs',
        h('div', 'bar', h('i', 'd r'), h('i', 'd y'), h('i', 'd g'), agent),
        h('div', 'body', h('div', 'head', title, badge), h('div', 'field'), h('div', 'field'), h('div', 'btn')),
      );
      this.cards.push({ el, agent, title, badge });
      this.root.append(el);
    }
    this.replaceChildren(
      h(
        'style',
        '',
        BASE('km-cards') +
          `
        km-cards .root { inset: 0; }
        km-cards .card { left: 0; top: 0; width: 360px; border-radius: 18px; background: ${C.paper}; color: ${C.paperInk}; overflow: hidden;
          box-shadow: 0 30px 70px -20px rgba(0,0,0,.8), 0 0 0 1px rgba(255,255,255,.08); transform-origin: 50% 50%; }
        km-cards .bar { display: flex; align-items: center; gap: 7px; height: 38px; padding: 0 14px; background: #f2f2f7; border-bottom: 1px solid #e5e5ea; }
        km-cards .d { width: 11px; height: 11px; border-radius: 50%; display: inline-block; }
        km-cards .r { background: #ff5f57; } km-cards .y { background: #febc2e; } km-cards .g { background: #28c840; }
        km-cards .agent { margin-left: auto; font-size: 21px; font-weight: 600; color: #48484a; }
        km-cards .body { padding: 18px 20px 20px; }
        km-cards .head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
        km-cards .title { font-size: 24px; font-weight: 700; }
        km-cards .badge { font-size: 21px; font-weight: 700; padding: 4px 10px; border-radius: 999px; }
        km-cards .field { height: 30px; border-radius: 8px; background: #f2f2f7; border: 1px solid #e5e5ea; margin-bottom: 10px; }
        km-cards .btn { height: 34px; border-radius: 9px; background: ${C.paperInk}; margin-top: 6px; }
      `,
      ),
      this.root,
    );
  }
  renderAt(t: number, p: Props, ctx: Ctx) {
    const items = p.items ?? [];
    if (!this.root || this.cards.length !== items.length) this.build(items.length);
    const W = ctx.width,
      H = ctx.height;
    this.cards.forEach((c, i) => {
      const [agent, title] = String(items[i]).split('|');
      text(c.agent, agent ?? '');
      text(c.title, title ?? '');
      const signed = p.signedAt >= 0 && t >= p.signedAt + i * 0.12;
      text(c.badge, signed ? '已登录' : '已登出');
      set(c.badge, 'background', signed ? 'rgba(48,209,88,.16)' : 'rgba(255,69,58,.12)');
      set(c.badge, 'color', signed ? '#1f9a44' : C.red);
      const [sx, sy, rot] = SPOTS[i % SPOTS.length];
      const a = p.at + i * p.stagger;
      const g = clamp(spring(t - a, 0.8, 0.22), 0, 1.2);
      const vis = clamp((t - a) / 0.12);
      // a slow float while they wait
      const fx = Math.sin(t * 0.9 + i * 1.7) * 6,
        fy = Math.cos(t * 0.8 + i * 2.3) * 8;
      let x = sx * W + fx,
        y = sy * H + fy,
        r = rot + Math.sin(t * 0.6 + i) * 1.2,
        s = p.scale * g,
        o = vis;
      if (p.gather >= 0) {
        const k = inOut((t - p.gather - i * 0.06) / 0.75);
        x = mix(x, W / 2, k);
        y = mix(y, H / 2, k);
        r = mix(r, 0, k);
        s = mix(s, p.scale * 0.22, k);
        o = vis * (1 - clamp((k - 0.7) / 0.3));
      }
      set(c.el, 'transform', `translate(${(x - 180).toFixed(1)}px, ${(y - 110).toFixed(1)}px) rotate(${r.toFixed(2)}deg) scale(${s.toFixed(4)})`);
      set(c.el, 'opacity', o.toFixed(3));
      set(c.el, 'filter', `blur(${((1 - clamp(ramp(t, a, 0.35))) * 10).toFixed(1)}px)`);
    });
  }
}
