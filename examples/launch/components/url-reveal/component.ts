// <url-reveal>: where to get it, the last thing a launch says: an address bar grows out of a dot, the address types
// itself in with a blinking caret, a pointer glides in and clicks, and the bar answers the click with a ripple of the
// primary colour; the kicker ("Available now") rises above it. Holds with a slow push and leaves together.
import { ARRIVE, FADE, POP, attr, baseCss, clamp, h, leaveAt, mix, s, set, stageAt, text, unitOf, widest, type Ctx } from './launch.ts';

type Props = {
  url: string;
  kicker: string;
  click: boolean;
  start: number;
  hold: number;
  exit: boolean;
  focus: number;
};

/** How many characters of the address show at t: one every `each` seconds from `from`, never more than it has. */
export const typedAt = (t: number, from: number, each: number, n: number) => Math.max(0, Math.min(n, Math.floor((t - from) / each) + 1));

export default class UrlReveal extends HTMLElement {
  private p?: {
    stage: HTMLElement;
    kick: HTMLElement;
    kmask: HTMLElement;
    bar: HTMLElement;
    lock: SVGElement;
    url: HTMLElement;
    caret: HTMLElement;
    pointer: SVGElement;
  };

  build() {
    const kick = h('div', 'kick');
    const kmask = h('div', 'kmask abs', kick);
    const lock = s('svg', { class: 'lock', viewBox: '0 0 24 24' });
    lock.append(s('path', { d: 'M7 11V8a5 5 0 0 1 10 0v3', fill: 'none' }), s('rect', { x: 5, y: 11, width: 14, height: 10, rx: 2.5 }));
    const url = h('span', 'url');
    const caret = h('span', 'caret');
    const bar = h('div', 'bar abs', lock, url, caret);
    const pointer = s('svg', { class: 'pointer', viewBox: '0 0 24 24' });
    pointer.append(s('path', { d: 'M5 3 L5 19 L9.5 15 L12.5 21.5 L15 20.3 L12 14 L18 14 Z' }));
    const stage = h('div', 'stage', kmask, bar, pointer as unknown as HTMLElement);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('url-reveal') +
          `
        url-reveal .bar { display: flex; align-items: center; overflow: hidden; background: var(--md-sys-color-surface-container-high);
          box-shadow: inset 0 0 0 0.03em var(--md-sys-color-outline-variant); white-space: nowrap; }
        url-reveal .lock { flex: none; position: relative; fill: var(--md-sys-color-on-surface-variant); stroke: var(--md-sys-color-on-surface-variant); stroke-width: 2.2; }
        url-reveal .url { position: relative; font-weight: 600; letter-spacing: -0.01em; }
        url-reveal .caret { position: relative; display: inline-block; margin-left: 0.04em; width: 0.06em; height: 1.05em; background: var(--md-sys-color-primary); border-radius: 0.03em; }
        url-reveal .kmask { overflow: hidden; left: 50%; transform: translateX(-50%); white-space: nowrap; }
        url-reveal .kick { color: var(--md-sys-color-primary); font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
        url-reveal .pointer { position: absolute; left: 0; top: 0; overflow: visible; fill: var(--md-sys-color-on-surface); stroke: var(--md-sys-color-surface); stroke-width: 1.4; stroke-linejoin: round; }
      `,
      ),
      stage,
    );
    this.p = { stage, kick, kmask, bar, lock, url, caret, pointer };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const P = this.p!;
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    const u = unitOf(ctx);
    const address = p.url ?? '';
    const chars = [...address];
    // the type: as large as fits 70 % of the width inside the bar
    let px = 120 * u;
    const full = widest([address], P.url, px);
    if (full > W * 0.62) px *= (W * 0.62) / full;
    const textW = widest([address], P.url, px);
    const barH = px * 1.9;
    const pad = barH * 0.42;
    const lockW = px * 0.8;
    const barW = pad + lockW + px * 0.35 + textW + px * 0.2 + pad;
    set(P.bar, 'fontSize', `${px}px`);
    set(P.url, 'fontSize', `${px}px`);
    set(P.lock, 'width', `${lockW}px`);
    set(P.lock, 'height', `${lockW}px`);
    set(P.lock, 'marginRight', `${px * 0.35}px`);
    set(P.bar, 'paddingLeft', `${pad}px`);
    set(P.bar, 'height', `${barH}px`);
    set(P.bar, 'borderRadius', `${barH / 2}px`);

    // the bar grows out of a dot on a spring, then the address types in
    const s0 = p.start;
    const g = t > s0 ? ctx.ease(POP, t - s0) : 0;
    const open = clamp(ctx.ease(ARRIVE, t - s0 - 0.25, 0.7));
    const w = mix(barH, barW, open) * clamp(g, 0, 1.2);
    const h0 = barH * clamp(g, 0, 1.2);
    set(P.bar, 'width', `${w.toFixed(1)}px`);
    set(P.bar, 'height', `${h0.toFixed(1)}px`);
    set(P.bar, 'left', `${((W - w) / 2).toFixed(1)}px`);
    set(P.bar, 'top', `${((H - h0) / 2 + px * 0.5).toFixed(1)}px`);
    set(P.bar, 'opacity', (t > s0 ? 1 : 0).toString());
    const typeFrom = s0 + 0.85;
    const each = Math.min(0.07, 1.4 / Math.max(1, chars.length));
    const n = t >= typeFrom ? typedAt(t, typeFrom, each, chars.length) : 0;
    text(P.url, chars.slice(0, n).join(''));
    const typed = typeFrom + each * chars.length;
    // the caret: solid while typing, blinking after (on for half of each 1.06 s)
    const blink = t < typed + 0.1 || (t - typed) % 1.06 < 0.53;
    set(P.caret, 'opacity', t >= typeFrom - 0.2 && blink ? '1' : '0');
    set(P.lock, 'opacity', clamp(ctx.ease(FADE, t - typeFrom + 0.3)).toFixed(3));
    set(P.url, 'opacity', open > 0.6 ? '1' : '0');

    // the pointer glides in from the lower right and clicks the bar; the bar answers with a ripple
    const clickAt = typed + 0.55;
    const glide = clamp(ctx.ease({ curve: 'inOut(3)', dur: 0.6 }, t - (clickAt - 0.6)));
    const pr = 96 * u;
    const tx = W / 2 + barW * 0.28;
    const ty = H / 2 + px * 0.5 + barH * 0.35;
    const press = t > clickAt ? Math.max(0, 1 - Math.abs(t - clickAt - 0.06) / 0.08) : 0;
    set(P.pointer as unknown as HTMLElement, 'width', `${pr}px`);
    set(P.pointer as unknown as HTMLElement, 'height', `${pr}px`);
    set(
      P.pointer as unknown as HTMLElement,
      'transform',
      `translate(${mix(W * 0.86, tx, glide).toFixed(1)}px, ${mix(H * 0.92, ty, glide).toFixed(1)}px) scale(${(1 - press * 0.15).toFixed(3)})`,
    );
    set(P.pointer as unknown as HTMLElement, 'opacity', p.click && t > clickAt - 0.6 ? clamp((t - clickAt + 0.6) / 0.15).toFixed(3) : '0');
    const rip = p.click && t > clickAt ? clamp(ctx.ease({ curve: 'out(3)', dur: 0.7 }, t - clickAt)) : 0;
    const rr = rip * barW * 1.2;
    // the ripple is painted into the bar itself (a radial gradient), so it can never spill past it
    const ox = tx - (W - barW) / 2;
    const oy = barH * 0.85;
    set(
      P.bar,
      'backgroundImage',
      rip > 0 && rip < 1
        ? `radial-gradient(circle at ${ox.toFixed(1)}px ${oy.toFixed(1)}px, color-mix(in srgb, var(--md-sys-color-primary) ${(28 * (1 - rip)).toFixed(1)}%, transparent) ${rr.toFixed(1)}px, transparent ${(rr + 1).toFixed(1)}px)`
        : 'none',
    );
    attr(P.pointer, 'aria-hidden', 'true');

    // the kicker rises above the bar as the address lands
    const kAt = typed - 0.2;
    const kpx = Math.max(30 * u, px * 0.5);
    set(P.kick, 'fontSize', `${kpx}px`);
    set(P.kmask, 'top', `${(H / 2 + px * 0.5 - barH / 2 - kpx * 2.1).toFixed(1)}px`);
    set(P.kmask, 'display', p.kicker ? '' : 'none');
    text(P.kick, p.kicker ?? '');
    const k = clamp(ctx.ease(ARRIVE, t - kAt, 0.7));
    set(P.kick, 'transform', `translateY(${((1 - k) * 110).toFixed(2)}%)`);
    set(P.kick, 'opacity', clamp(ctx.ease(FADE, t - kAt)).toFixed(3));

    const landed = p.click ? clickAt + 0.7 : typed + 0.3;
    stageAt(P.stage, t, landed, leaveAt(ctx, landed, p.hold), p.exit, p.focus, u, ctx);
  }
}
