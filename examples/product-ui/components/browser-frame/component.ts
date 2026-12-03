// <browser-frame>: a desktop browser window, drawn in the scheme's own surfaces (not any one browser's look): three
// window dots, a tab, an address bar whose address can be typed in (`typed`), and a page that shows a screenshot
// (`src`, scrolled by `scroll`) or the layers under it (`screen: transparent`). It rises into place on its own.
import { ENTER, baseCss, clamp, h, mix, screen, set, type Ctx } from './ui.ts';

type Props = {
  src: string;
  scroll: number;
  screen: string;
  url: string;
  title: string;
  typed: number;
  typeAt: number;
  tiltX: number;
  tiltY: number;
  shadow: boolean;
  enter: 'rise' | 'scale' | 'none';
};

/** How many of n characters a person has typed s seconds after starting: about 14 a second, unevenly (the same
 * every render). */
export function typedAt(n: number, s: number): number {
  let at = 0;
  for (let i = 0; i < n; i++) {
    const jitter = 0.5 + (Math.sin(i * 12.9898) * 43758.5453 - Math.floor(Math.sin(i * 12.9898) * 43758.5453));
    at += (1 / 14) * jitter;
    if (at > s) return i;
  }
  return n;
}

/** When the last of n characters lands, in seconds after typing starts. */
export function doneAt(n: number): number {
  let at = 0;
  for (let i = 0; i < n; i++) at += (1 / 14) * (0.5 + (Math.sin(i * 12.9898) * 43758.5453 - Math.floor(Math.sin(i * 12.9898) * 43758.5453)));
  return at;
}

/** The window's bar height for a window w px wide (64 px at 1440, so its type reads on video), so a layer meant for the page can go under it. */
export const barHeight = (w: number) => Math.max(36, (w * 64) / 1440);

export default class BrowserFrame extends HTMLElement {
  private p?: {
    win: HTMLElement;
    bar: HTMLElement;
    dots: HTMLElement[];
    tab: HTMLElement;
    tabText: HTMLElement;
    addr: HTMLElement;
    lock: HTMLElement;
    url: HTMLElement;
    caret: HTMLElement;
    scr: ReturnType<typeof screen>;
    stage: HTMLElement;
  };

  build() {
    const dots = [h('i', 'dot'), h('i', 'dot'), h('i', 'dot')];
    const tabText = h('span', 'tt');
    const tab = h('div', 'tab', h('i', 'fav'), tabText);
    const lock = h('i', 'lock');
    const url = h('span', 'url');
    const caret = h('i', 'caret');
    const addr = h('div', 'addr', lock, url, caret);
    const bar = h('div', 'bar', h('div', 'dots', ...dots), tab, addr);
    const scr = screen('page');
    const win = h('div', 'win', bar, scr.el);
    const stage = h('div', 'stage', win);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('browser-frame') +
          `
        browser-frame .stage { position: absolute; inset: 0; perspective: 2600px; }
        browser-frame .win { position: absolute; inset: 0; overflow: hidden; will-change: transform; background: var(--md-sys-color-surface-container); }
        browser-frame .bar { position: absolute; left: 0; right: 0; top: 0; display: flex; align-items: center; background: var(--md-sys-color-surface-container-high); border-bottom: 1px solid var(--md-sys-color-outline-variant); }
        browser-frame .dots { display: flex; }
        browser-frame .dot { display: block; border-radius: 50%; background: var(--md-sys-color-outline-variant); }
        browser-frame .tab { display: flex; align-items: center; align-self: flex-end; background: var(--md-sys-color-surface-container); color: var(--md-sys-color-on-surface); white-space: nowrap; overflow: hidden; }
        browser-frame .fav { display: block; flex: none; border-radius: 30%; background: var(--md-sys-color-primary); }
        browser-frame .tt { overflow: hidden; text-overflow: ellipsis; }
        browser-frame .addr { flex: 1; display: flex; align-items: center; background: var(--md-sys-color-surface-container-lowest); color: var(--md-sys-color-on-surface-variant); white-space: pre; overflow: hidden; }
        browser-frame .lock { display: block; flex: none; border: solid var(--md-sys-color-on-surface-variant); border-radius: 2px; box-sizing: border-box; }
        browser-frame .caret { display: block; flex: none; background: var(--md-sys-color-primary); }
        browser-frame .page { position: absolute; left: 0; right: 0; bottom: 0; overflow: hidden; }
      `,
      ),
      stage,
    );
    this.p = { win, bar, dots, tab, tabText, addr, lock, url, caret, scr, stage };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const { win, bar, dots, tab, tabText, addr, lock, url, caret, scr } = this.p!;
    const W = ctx.width || 1440;
    const bh = barHeight(W);
    const u = bh / 44;
    const px = (v: number) => `${v.toFixed(2)}px`;
    set(win, 'borderRadius', px(12 * u));
    set(
      win,
      'boxShadow',
      p.shadow === false
        ? `0 0 0 1px var(--md-sys-color-outline-variant)`
        : `0 0 0 1px var(--md-sys-color-outline-variant), 0 ${px(24 * u)} ${px(60 * u)} rgba(0,0,0,${ctx.theme === 'dark' ? 0.5 : 0.18})`,
    );
    set(bar, 'height', px(bh));
    set(bar, 'padding', `0 ${px(14 * u)}`);
    set(bar, 'gap', px(14 * u));
    set(bar, 'fontSize', px(16.5 * u));
    dots.forEach((d) => {
      set(d, 'width', px(12 * u));
      set(d, 'height', px(12 * u));
      set(d, 'marginRight', px(8 * u));
    });
    set(tab, 'height', px(bh - 8 * u));
    set(tab, 'padding', `0 ${px(14 * u)}`);
    set(tab, 'gap', px(8 * u));
    set(tab, 'maxWidth', px(220 * u));
    set(tab, 'borderRadius', `${px(10 * u)} ${px(10 * u)} 0 0`);
    const fav = tab.firstElementChild as HTMLElement;
    set(fav, 'width', px(14 * u));
    set(fav, 'height', px(14 * u));
    tabText.textContent = p.title || 'New tab';
    set(addr, 'height', px(bh - 14 * u));
    set(addr, 'borderRadius', px(999));
    set(addr, 'padding', `0 ${px(14 * u)}`);
    set(addr, 'gap', px(8 * u));
    set(lock, 'width', px(9 * u));
    set(lock, 'height', px(8 * u));
    set(lock, 'borderWidth', px(1.5 * u));
    // the address types in, one character at a time, with a caret that blinks once it has finished
    const full = p.url || '';
    const chars = [...full];
    const own = (p.typeAt ?? -1) >= 0 ? typedAt(chars.length, t - p.typeAt) : null;
    const n = own ?? Math.round(chars.length * clamp(p.typed ?? 1));
    const typed = chars.length ? n / chars.length : 1;
    url.textContent = chars.slice(0, n).join('');
    // the caret sits right after the last character (no gap), solid while keys land, blinking just before and after
    set(caret, 'width', px(1.5 * u));
    set(caret, 'height', px(19 * u));
    set(caret, 'marginLeft', px(-8 * u + 1 * u));
    let on: boolean;
    if (own !== null) {
      const s0 = t - p.typeAt;
      const done = n === chars.length ? s0 - doneAt(chars.length) : -1;
      const typing = s0 >= 0 && n < chars.length;
      on = typing || (s0 >= -0.6 && s0 < 0 && Math.floor(s0 * 2.4) % 2 === 0) || (done >= 0 && done < 1 && Math.floor(done * 2.4) % 2 === 0);
    } else on = typed > 0 && typed < 1;
    set(caret, 'opacity', on ? '1' : '0');
    set(scr.el, 'top', px(bh));
    const fill = p.screen === 'transparent' ? 'transparent' : p.screen ? p.screen : 'var(--md-sys-color-surface)';
    set(win, 'background', fill === 'transparent' ? 'transparent' : 'var(--md-sys-color-surface-container)');
    scr.draw(p.src || '', p.scroll || 0, ctx, fill);
    // entrance and lean
    const k = p.enter === 'none' ? 1 : ctx.ease(ENTER, clamp(t / 0.9), 1);
    set(win, 'opacity', p.enter === 'none' ? '1' : clamp(k * 1.6).toFixed(3));
    const rise = p.enter === 'rise' ? (1 - k) * (ctx.height || 900) * 0.08 : 0;
    const sc = p.enter === 'scale' ? mix(0.92, 1, k) : 1;
    set(
      win,
      'transform',
      `translateY(${rise.toFixed(2)}px) rotateX(${(p.tiltX || 0).toFixed(2)}deg) rotateY(${(p.tiltY || 0).toFixed(2)}deg) scale(${sc.toFixed(4)})`,
    );
  }
}
