// <screen-card>: a screenshot shown as a figure in a manual. window: a dark title bar with the figure's label and a
// recording light whose clock counts the seconds it has been on, the three-colour strip under it, the picture below;
// phone: the same picture in a slim ink body with its corner cut. It opens like a shutter, top to bottom, and can carry a
// hatched shadow. Keyframe `scroll` (px of the picture at its own width) to move down a long page. Fills its box.
import {
  baseCss,
  clamp,
  cut,
  decode,
  exitStyle,
  h,
  hatch,
  MECH,
  palette,
  set,
  step,
  text,
  useFont,
  themeOf,
  type Ctx,
  type Look,
  font,
  weightVars,
} from './kit.ts';

type Props = Look & { src: string; look: 'window' | 'phone'; label: string; rec: boolean; scroll: number; shadow: boolean; fit: 'width' | 'cover' };

export default class ScreenCard extends HTMLElement {
  private p?: {
    root: HTMLElement;
    shadow: HTMLElement;
    body: HTMLElement;
    bar: HTMLElement;
    label: HTMLElement;
    rec: HTMLElement;
    strip: HTMLElement;
    screen: HTMLElement;
    img: HTMLImageElement;
  };
  private loaded = '';

  build() {
    const label = h('div', 'eyebrow label');
    const rec = h('div', 'eyebrow rec num');
    const bar = h('div', 'bar', label, rec);
    const strip = h('div', 'strip', h('i'), h('i'), h('i'));
    const img = document.createElement('img');
    img.alt = '';
    const screen = h('div', 'screen');
    const body = h('div', 'body', bar, strip, screen);
    const shadow = h('div', 'shadow');
    const root = h('div', 'root', shadow, body);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('screen-card') +
          `
        screen-card .root, screen-card .body, screen-card .shadow { position: absolute; inset: 0; }
        screen-card .body { display: flex; flex-direction: column; overflow: hidden; }
        screen-card .bar { display: flex; justify-content: space-between; align-items: center; flex: none; }
        screen-card .strip { display: flex; flex: none; }
        screen-card .strip i { flex: 1; display: block; }
        screen-card .screen { flex: 1; min-height: 0; background-repeat: no-repeat; }
      `,
      ),
      root,
    );
    this.p = { root, shadow, body, bar, label, rec, strip, screen, img };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    weightVars(this, ctx);
    if (!this.p) this.build();
    useFont(ctx);
    const q = this.p!;
    const c = palette(themeOf(p, ctx), p.accent, p.paper);
    const W = ctx.width || 960,
      H = ctx.height || 600;
    const phone = p.look === 'phone';
    const u = phone ? W / 390 : W / 1280;
    const f = ctx.frame;

    // the picture, waited for so a render never shows it half loaded
    const url = p.src ? (ctx.src ? ctx.src(p.src) : p.src) : '';
    if (url !== this.loaded) {
      this.loaded = url;
      if (url) {
        q.img.src = url;
        ctx.wait?.(q.img.decode().catch(() => undefined));
      }
    }
    set(q.screen, 'backgroundImage', url ? `url("${url}")` : 'none');
    set(q.screen, 'backgroundColor', c.panel);
    const sw = phone ? W - 2 * 10 * u : W;
    const k = q.img.naturalWidth ? sw / q.img.naturalWidth : 1;
    const sh = q.screen.clientHeight || H;
    const end = q.img.naturalHeight ? Math.max(0, q.img.naturalHeight - sh / k) : 0;
    set(q.screen, 'backgroundSize', p.fit === 'cover' ? 'cover' : '100% auto');
    set(q.screen, 'backgroundPosition', p.fit === 'cover' ? 'center top' : `0px ${(-clamp(p.scroll ?? 0, 0, end) * k).toFixed(2)}px`);

    // the bar and strip (window), or a slim body (phone)
    const barH = phone ? 0 : 34 * u * 1.6;
    set(q.bar, 'display', phone ? 'none' : 'flex');
    set(q.bar, 'height', `${barH}px`);
    set(q.bar, 'padding', `0 ${(18 * u * 1.6).toFixed(1)}px`);
    set(q.bar, 'background', c.bar);
    set(q.bar, 'color', c.barText);
    set(q.label, 'fontSize', font(ctx, 'micro', Math.max(u, 0.6)));
    set(q.rec, 'fontSize', font(ctx, 'micro', Math.max(u, 0.6)));
    text(
      q.label,
      decode(
        p.label ?? '',
        step(t, 0.2, 0.36, (x) => x),
        f,
        3,
      ),
    );
    const secs = Math.max(0, Math.floor(t));
    set(q.rec, 'display', p.rec === false ? 'none' : 'block');
    text(q.rec, `■ REC ${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`);
    set(q.strip, 'display', phone ? 'none' : 'flex');
    set(q.strip, 'height', `${Math.max(2, 3 * u * 1.6).toFixed(1)}px`);
    c.tri.forEach((col, i) => set(q.strip.children[i] as HTMLElement, 'background', col));
    set(q.body, 'background', phone ? c.bar : c.panel);
    set(q.body, 'padding', phone ? `${(10 * u).toFixed(1)}px` : '0');
    set(q.body, 'boxShadow', phone ? 'none' : `0 0 0 ${Math.max(1, u).toFixed(2)}px ${c.ink}`);

    // a shutter, top to bottom
    const ko = step(t, 0, 0.36, MECH);
    const clip = phone ? cut(W, H, { tr: 26 * u }) : 'none';
    set(q.body, 'clipPath', ko < 1 ? `inset(0 0 ${((1 - ko) * 100).toFixed(2)}% 0)` : clip);
    const sOn = p.shadow === true;
    set(q.shadow, 'display', sOn ? 'block' : 'none');
    if (sOn) {
      const o = 18 * u * (phone ? 1 : 1.6);
      set(q.shadow, 'transform', `translate(${o}px, ${o}px)`);
      set(q.shadow, 'background', hatch(c.ink, u * (phone ? 1 : 1.6)));
      set(q.shadow, 'opacity', step(t, 0.3, 0.3).toFixed(3));
    }
    exitStyle(q.root, t, ctx, p.exit);
  }
}
