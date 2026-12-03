// <count-up>: one big number that lands on its value. `roll` spins each digit like a slot reel, the columns settling
// left to right with a little motion blur while they spin; off, it counts on a long decelerating curve. `look: tile`
// sets it on a card with a bar that fills with it (the old stat-tile); `plain` sets it on the frame. A prefix ($) and a
// suffix (%, k, +) sit beside it, the label under it. Keyframe `focus` to push it back.
import { COUNT, FADE, LABEL, POP, baseCss, clamp, fmt, h, leaveAt, mix, set, stageAt, text, type Ctx } from './data.ts';

type Props = {
  target: number;
  places: number;
  prefix: string;
  suffix: string;
  label: string;
  look: 'plain' | 'tile';
  roll: boolean;
  start: number;
  hold: number;
  exit: boolean;
  focus: number;
};

/** Where one reel stands at time s (in cells: the digit is that mod 10). Every reel starts spinning at once; column
 * j of n turns 2 + j times and lands 0.18 s after the one to its left, so the number settles left to right. */
export function reelAt(digit: number, column: number, s: number, ease: (s: number, dur: number) => number): number {
  const turns = 2 + column;
  const k = clamp(ease(s, COUNT.dur * 0.75 + column * 0.18));
  return (turns * 10 + digit) * k;
}

/** The text of the number as it will stand, split into reels (digits) and the marks between them (commas, a point). */
export function partsOf(v: number, places: number): { ch: string; digit: number }[] {
  return [...fmt(Math.abs(v), places)].map((ch) => ({ ch, digit: /\d/.test(ch) ? Number(ch) : -1 }));
}

export default class CountUp extends HTMLElement {
  private p?: {
    stage: HTMLElement;
    card: HTMLElement;
    row: HTMLElement;
    pre: HTMLElement;
    num: HTMLElement;
    suf: HTMLElement;
    label: HTMLElement;
    track: HTMLElement;
    fill: HTMLElement;
    cells: { box: HTMLElement; strip: HTMLElement | null; digit: number }[];
  };
  private shown = '';
  private fitted = '';

  build(p: Props, places: number) {
    const parts = partsOf(p.target, places);
    const cells = parts.map(({ ch, digit }) => {
      if (digit < 0) return { box: h('span', 'mark', ch), strip: null, digit };
      // a reel shows two digits at a time, the one standing and the one coming, and slides between them
      const strip = h('span', 'strip', h('span', 'd', '0'), h('span', 'd', '1'));
      return { box: h('span', 'reel', strip), strip, digit };
    });
    const pre = h('span', 'affix', p.prefix);
    const suf = h('span', 'affix', p.suffix);
    const num = h('span', 'num', ...cells.map((c) => c.box));
    const row = h('div', 'row', pre, num, suf);
    const label = h('div', 'label', p.label);
    const fill = h('div', 'fill');
    const track = h('div', 'track', fill);
    const card = h('div', 'card', row, label, track);
    const stage = h('div', 'stage', card);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('count-up') +
          `
        count-up .card { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; align-items: center; box-sizing: border-box; }
        count-up[data-look=tile] .card { align-items: flex-start; justify-content: flex-end; background: var(--md-sys-color-surface-container-high); border-radius: var(--md-sys-shape-corner-extra-large, 28px); overflow: hidden; }
        count-up .row { display: flex; align-items: baseline; font-weight: 700; line-height: 1; letter-spacing: -0.02em; white-space: nowrap; width: max-content; }
        count-up .num { display: inline-flex; color: var(--md-sys-color-primary); }
        count-up .affix { color: var(--md-sys-color-primary); }
        count-up .affix:empty { display: none; }
        count-up .reel { display: inline-block; height: 1em; overflow: hidden; position: relative; width: 0.62em; text-align: center;
          -webkit-mask-image: linear-gradient(transparent, #000 14%, #000 86%, transparent); mask-image: linear-gradient(transparent, #000 14%, #000 86%, transparent); }
        count-up .strip { display: flex; flex-direction: column; will-change: transform; }
        count-up .d { height: 1em; line-height: 1; }
        count-up .label { white-space: normal; text-wrap: balance; text-align: center; }
        count-up[data-look=tile] .label { text-align: left; }
        count-up .label:empty { display: none; }
        count-up .track { display: none; align-self: stretch; border-radius: 999px; background: var(--md-sys-color-secondary-container); overflow: hidden; }
        count-up[data-look=tile] .track { display: block; }
        count-up .fill { height: 100%; border-radius: inherit; background: var(--md-sys-color-primary); transform-origin: left; }
      `,
      ),
      stage,
    );
    this.p = { stage, card, row, pre, num, suf, label, track, fill, cells };
    this.shown = JSON.stringify([p.target, places, p.prefix, p.suffix, p.label]);
    this.fitted = '';
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    const places = p.places >= 0 ? p.places : (String(p.target).split('.')[1] ?? '').length;
    if (this.shown !== JSON.stringify([p.target, places, p.prefix, p.suffix, p.label])) this.build(p, places);
    const P = this.p!;
    const W = ctx.width || 1200;
    const H = ctx.height || 600;
    const tile = p.look === 'tile';
    this.dataset.look = tile ? 'tile' : 'plain';
    // sizes follow the box (designed at 1200 × 600 plain, 640 × 560 as a tile); the number shrinks to fit its width
    const u = tile ? Math.max(0.25, Math.min(W / 640, H / 560)) : Math.max(0.25, Math.min(W / 1200, H / 600));
    set(this, 'fontSize', `${u}px`);
    const pad = tile ? 56 * u : 0;
    const key = `${W}x${H}|${this.shown}|${p.look}`;
    if (key !== this.fitted) {
      this.fitted = key;
      set(P.card, 'padding', `${pad}px`);
      set(P.card, 'gap', `${(tile ? 20 : 28) * u}px`);
      set(P.track, 'height', `${18 * u}px`);
      set(P.label, 'fontSize', `${(tile ? 40 : LABEL * 1.2) * u}px`);
      set(P.label, 'maxWidth', `${W - 2 * pad}px`);
      const size = (tile ? 140 : 280) * u;
      set(P.row, 'fontSize', `${size}px`);
      // fit: the row's width at this size, measured once, never from the moving reels
      const room = W - 2 * pad;
      const labelH = p.label ? (tile ? 40 : LABEL * 1.2) * u * 1.25 * 2 + 28 * u : 0;
      const tall = (H - 2 * pad - labelH - (tile ? 38 * u : 0)) / 1.05;
      const wide = P.row.offsetWidth;
      const fit = Math.min(1, wide > 0 ? room / wide : 1, tall / size);
      if (fit < 1) set(P.row, 'fontSize', `${size * fit}px`);
    }

    const s0 = p.start + 0.15;
    const landed = s0 + 0.25 + COUNT.dur + (p.roll ? 0.18 * P.cells.length : 0);
    const out = leaveAt(ctx, landed, p.hold);
    stageAt(P.stage, null, t, p.start, landed, out, p.exit, p.focus, u, ctx);

    // the card (or the plain number) springs in
    const k = Math.max(0, ctx.ease(POP, t - p.start));
    set(P.card, 'transform', `translateY(${((1 - k) * 60 * u).toFixed(2)}px) scale(${mix(0.88, 1, k).toFixed(4)})`);
    set(P.card, 'opacity', clamp(ctx.ease(FADE, t - p.start)).toFixed(3));
    const la = clamp(ctx.ease(FADE, t - s0 - 0.3));
    set(P.label, 'opacity', la.toFixed(3));

    const count = (s: number, dur = COUNT.dur) => ctx.ease(COUNT, s, dur);
    const c = clamp(count(t - s0 - 0.25));
    set(P.fill, 'transform', `scaleX(${c.toFixed(4)})`);
    if (p.roll) {
      // each reel spins and lands, left to right; blur follows its speed
      let column = 0;
      for (const cell of P.cells) {
        if (!cell.strip) {
          set(cell.box, 'opacity', clamp(ctx.ease(FADE, t - s0 - 0.25)).toFixed(3));
          continue;
        }
        const s = t - s0 - 0.25;
        const at = reelAt(cell.digit, column, s, count);
        const next = reelAt(cell.digit, column, s + 1 / (ctx.fps || 30), count);
        const pos = at % 10;
        const now = Math.floor(pos);
        text(cell.strip.firstElementChild!, String(now % 10));
        text(cell.strip.lastElementChild!, String((now + 1) % 10));
        set(cell.strip, 'transform', `translateY(${(now - pos).toFixed(4)}em)`);
        const speed = Math.abs(next - at);
        set(cell.strip, 'filter', speed > 0.05 ? `blur(${Math.min(0.06, speed * 0.02).toFixed(4)}em)` : '');
        column++;
      }
    } else {
      // a plain count: the reels show the digits of the value so far, without rolling
      const shown = partsOf(p.target * c, places);
      const pad0 = P.cells.length - shown.length;
      P.cells.forEach((cell, i) => {
        const now = shown[i - pad0];
        if (cell.strip) {
          const d = now && now.digit >= 0 ? now.digit : 0;
          text(cell.strip.firstElementChild!, String(d));
          set(cell.strip, 'transform', '');
          set(cell.strip, 'filter', '');
          set(cell.box, 'display', i < pad0 ? 'none' : '');
        } else set(cell.box, 'display', i < pad0 || !now || now.digit >= 0 ? 'none' : '');
      });
    }
    text(P.label, p.label);
  }
}
