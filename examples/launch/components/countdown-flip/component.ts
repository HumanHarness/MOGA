// <countdown-flip>: 3, 2, 1 on a split-flap card: each second the top half of the number folds down over the next, with a
// ring round the card draining as the second runs out; on zero the word ("Live") pops out of the card on a spring and
// the ring bursts outward. Holds with a slow push and leaves together.
import { HIT, LEAVE, POP, attr, baseCss, clamp, h, leaveAt, mix, s, set, stageAt, text, unitOf, type Ctx } from './launch.ts';

type Props = {
  from: number;
  word: string;
  each: number;
  start: number;
  hold: number;
  exit: boolean;
  focus: number;
};

/** The number showing at t, the one before it and how far its flip has run (0 to 1; flips take `flip` seconds).
 * Past the last number, n is 0 (the word). */
export function tickAt(t: number, start: number, each: number, from: number, flip: number): { n: number; prev: number; k: number } {
  const i = Math.floor((t - start) / each);
  if (t < start) return { n: from, prev: from, k: 1 };
  const n = Math.max(0, from - i);
  const prev = Math.min(from, n + 1);
  const since = t - start - i * each;
  return { n, prev: i === 0 ? from : prev, k: i === 0 ? 1 : clamp(since / flip) };
}

/** A half of the card: a box that shows only the top or the bottom half of a number. */
function half(cls: string) {
  const num = h('div', 'num');
  return { box: h('div', `half ${cls}`, num), num };
}

export default class CountdownFlip extends HTMLElement {
  private p?: {
    stage: HTMLElement;
    card: HTMLElement;
    top: ReturnType<typeof half>;
    bottom: ReturnType<typeof half>;
    flapTop: ReturnType<typeof half>;
    flapBottom: ReturnType<typeof half>;
    ring: SVGElement;
    track: SVGElement;
    arc: SVGElement;
    word: HTMLElement;
  };

  build() {
    const top = half('top');
    const bottom = half('bottom');
    const flapTop = half('top flap');
    const flapBottom = half('bottom flap');
    const seam = h('div', 'seam');
    const card = h('div', 'card abs', top.box, bottom.box, flapTop.box, flapBottom.box, seam);
    const ring = s('svg', { class: 'ring', viewBox: '0 0 100 100' });
    const track = s('circle', { cx: 50, cy: 50, r: 47, fill: 'none', class: 'track' });
    const arc = s('circle', { cx: 50, cy: 50, r: 47, fill: 'none', class: 'arc', pathLength: 100, transform: 'rotate(-90 50 50)' });
    ring.append(track, arc);
    const word = h('div', 'word abs');
    const stage = h('div', 'stage', ring as unknown as HTMLElement, card, word);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('countdown-flip') +
          `
        countdown-flip .card { perspective: 6em; }
        countdown-flip .half { position: absolute; left: 0; right: 0; height: 50%; overflow: hidden; background: var(--md-sys-color-surface-container-highest);
          backface-visibility: hidden; }
        countdown-flip .half.top { top: 0; border-radius: 0.12em 0.12em 0 0; transform-origin: 50% 100%; }
        countdown-flip .half.bottom { bottom: 0; border-radius: 0 0 0.12em 0.12em; transform-origin: 50% 0%; }
        countdown-flip .num { position: absolute; left: 0; right: 0; height: 200%; display: flex; align-items: center; justify-content: center;
          font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; color: var(--md-sys-color-on-surface); }
        countdown-flip .half.bottom .num { bottom: 0; }
        countdown-flip .seam { position: absolute; left: 0; right: 0; top: 50%; height: 0.012em; margin-top: -0.006em; background: var(--md-sys-color-surface); }
        countdown-flip .ring { position: absolute; overflow: visible; }
        countdown-flip .track { stroke: var(--md-sys-color-surface-container-high); }
        countdown-flip .arc { stroke: var(--md-sys-color-primary); stroke-linecap: round; }
        countdown-flip .word { left: 50%; font-weight: 800; letter-spacing: -0.03em; line-height: 1; color: var(--md-sys-color-primary); white-space: nowrap; }
      `,
      ),
      stage,
    );
    this.p = { stage, card, top, bottom, flapTop, flapBottom, ring, track, arc, word };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const P = this.p!;
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    const u = unitOf(ctx);
    const from = Math.max(1, Math.min(99, Math.round(p.from || 3)));
    const each = Math.max(0.4, p.each || 1);
    const flip = Math.min(0.32, each * 0.4);
    const s0 = p.start;

    // the card: square-ish, the number's em; the ring round it
    const em = 300 * u;
    const cw = em * (String(from).length > 1 ? 1.25 : 0.85);
    const ch = em * 1.1;
    set(P.card, 'fontSize', `${em}px`);
    set(P.card, 'width', `${cw}px`);
    set(P.card, 'height', `${ch}px`);
    set(P.card, 'left', `${(W - cw) / 2}px`);
    set(P.card, 'top', `${(H - ch) / 2}px`);
    const rr = Math.hypot(cw, ch) / 2 + 40 * u;
    set(P.ring as unknown as HTMLElement, 'width', `${2 * rr}px`);
    set(P.ring as unknown as HTMLElement, 'height', `${2 * rr}px`);
    set(P.ring as unknown as HTMLElement, 'left', `${W / 2 - rr}px`);
    set(P.ring as unknown as HTMLElement, 'top', `${H / 2 - rr}px`);
    const sw = (10 * u * 100) / (2 * rr);
    attr(P.track, 'stroke-width', sw.toFixed(2));
    attr(P.arc, 'stroke-width', sw.toFixed(2));

    // the card arrives with a hit before the first second starts
    const enter = clamp(ctx.ease(HIT, t - s0 + 0.35));
    const { n, prev, k } = tickAt(t, s0, each, from, flip);
    const done = t >= s0 + from * each;
    // the flip: the old top folds down (0 → -90°), then the new bottom unfolds (90° → 0) onto the card
    const shown = done ? 1 : n;
    const old = done ? 1 : prev;
    text(P.top.num, String(shown));
    text(P.bottom.num, String(old));
    text(P.flapTop.num, String(old));
    text(P.flapBottom.num, String(shown));
    const a = clamp(k * 2);
    const b = clamp(k * 2 - 1);
    set(P.flapTop.box, 'transform', `rotateX(${(-90 * ctx.ease({ curve: 'in(2)', dur: 1 }, a)).toFixed(2)}deg)`);
    set(P.flapTop.box, 'visibility', k < 0.5 ? 'visible' : 'hidden');
    set(P.flapBottom.box, 'transform', `rotateX(${(90 * (1 - ctx.ease({ curve: 'out(2)', dur: 1 }, b))).toFixed(2)}deg)`);
    set(P.flapBottom.box, 'visibility', k >= 0.5 ? 'visible' : 'hidden');
    // once the bottom half has landed, the card shows the new number whole
    if (k >= 1) text(P.bottom.num, String(shown));

    // the ring drains over each second; on zero it bursts outward and fades
    const inSec = t < s0 ? 0 : ((t - s0) % each) / each;
    const burst = done ? clamp(ctx.ease({ curve: 'out(3)', dur: 0.6 }, t - s0 - from * each)) : 0;
    attr(P.arc, 'stroke-dasharray', `${((done ? 0 : 1 - inSec) * 100).toFixed(2)} 200`);
    set(P.ring as unknown as HTMLElement, 'transform', `scale(${(mix(0.7, 1, enter) * (1 + burst * 0.3)).toFixed(4)})`);
    set(P.ring as unknown as HTMLElement, 'opacity', ((t > s0 - 0.35 ? 1 : 0) * (1 - burst)).toFixed(3));
    set(P.ring as unknown as HTMLElement, 'display', burst >= 1 ? 'none' : '');

    // on zero: the card folds away and the word pops out of it
    const zeroAt = s0 + from * each;
    const away = done ? clamp(ctx.ease(LEAVE, t - zeroAt)) : 0;
    set(P.card, 'transform', `scale(${(mix(1.6, 1, enter) * (1 - away * 0.4)).toFixed(4)})`);
    set(P.card, 'opacity', ((t > s0 - 0.35 ? clamp((t - s0 + 0.35) / 0.06) : 0) * (1 - away)).toFixed(3));
    set(P.card, 'display', away >= 1 ? 'none' : '');
    set(P.card, 'filter', enter < 0.999 ? `blur(${((1 - enter) * 14 * u).toFixed(2)}px)` : '');
    text(P.word, p.word ?? '');
    const wpx = 260 * u;
    set(P.word, 'fontSize', `${wpx}px`);
    set(P.word, 'top', `${H / 2 - wpx * 0.5}px`);
    const pop = done ? ctx.ease(POP, t - zeroAt - 0.08) : 0;
    set(P.word, 'transform', `translateX(-50%) scale(${Math.max(0, pop).toFixed(4)})`);
    set(P.word, 'opacity', (done && p.word ? clamp((t - zeroAt - 0.08) / 0.1) : 0).toFixed(3));

    const landed = zeroAt + 0.6;
    stageAt(P.stage, t, landed, leaveAt(ctx, landed, p.hold), p.exit, p.focus, u, ctx);
  }
}
