// <chapter-card>: a section break. The chapter number hits hard and huge in the primary colour, a rule draws out from
// it, and the kicker and title rise out of their masks beside it; it holds with a slow push and leaves to the left.
// Keyframe `focus` to push it back.
import { ARRIVE, DRAW, FADE, GROW, HIT, LEAVE, baseCss, clamp, h, leaveAt, mix, set, stageAt, text, widest, type Ctx } from './note.ts';

type Props = {
  number: string;
  title: string;
  kicker: string;
  align: 'left' | 'center';
  start: number;
  hold: number;
  exit: boolean;
  focus: number;
};

export default class ChapterCard extends HTMLElement {
  private p?: { stage: HTMLElement; num: HTMLElement; rule: HTMLElement; kicker: HTMLElement; title: HTMLElement; kmask: HTMLElement; tmask: HTMLElement };

  build() {
    const num = h('div', 'abs num');
    const rule = h('div', 'abs rule');
    const kicker = h('div', 'kicker');
    const title = h('div', 'ttl');
    const kmask = h('div', 'abs mask', kicker);
    const tmask = h('div', 'abs mask', title);
    const stage = h('div', 'stage', num, rule, kmask, tmask);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('chapter-card') +
          `
        chapter-card .num { font-weight: 800; line-height: 0.8; letter-spacing: -0.04em; color: var(--md-sys-color-primary); transform-origin: 30% 60%; white-space: nowrap; }
        chapter-card .rule { background: var(--md-sys-color-primary); transform-origin: left center; border-radius: 999px; }
        chapter-card .mask { overflow: hidden; padding: 0.08em 0.04em 0.16em; margin: -0.08em -0.04em -0.16em; }
        chapter-card .kicker { font-weight: 600; letter-spacing: 0.14em; text-transform: uppercase; color: var(--md-sys-color-on-surface-variant); white-space: nowrap; }
        chapter-card .ttl { font-weight: 700; letter-spacing: -0.02em; line-height: 1.05; text-wrap: balance; }
      `,
      ),
      stage,
    );
    this.p = { stage, num, rule, kicker, title, kmask, tmask };
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (!this.p) this.build();
    const P = this.p!;
    const W = ctx.width || 1920;
    const H = ctx.height || 1080;
    const u = Math.max(0.25, Math.min(W / 1920, H / 1080));
    set(this, 'fontSize', `${u}px`);
    text(P.num, p.number);
    text(P.kicker, p.kicker);
    text(P.title, p.title);
    const center = p.align === 'center';
    // the number's size: 340 px at 1080p, smaller if it would take more than 40 % of the width
    let numPx = 340 * u;
    const nw = widest([p.number], P.num, numPx);
    if (nw > W * 0.4) numPx *= (W * 0.4) / nw;
    const titlePx = Math.min(104 * u, ((W * 0.5) / Math.max(6, [...p.title].length)) * 1.9);
    const kickerPx = 34 * u;
    set(P.num, 'fontSize', `${numPx}px`);
    set(P.title, 'fontSize', `${titlePx}px`);
    set(P.kicker, 'fontSize', `${kickerPx}px`);
    const numW = widest([p.number], P.num, numPx);
    const gap = 56 * u;
    const textW = Math.min(W * 0.48, Math.max(widest([p.title], P.title, titlePx), widest([p.kicker], P.kicker, kickerPx)));
    // left: inside the 10 % title-safe margin; centre: the number over the text
    // the text group: kicker, rule, title, stacked; its height from the type sizes (never from the moving layout)
    const kickH = p.kicker ? kickerPx * 1.2 + 14 * u : 0;
    const ruleH = 6 * u;
    const titleGap = 26 * u;
    const titleH = titlePx * 1.05;
    const groupH = kickH + ruleH + titleGap + titleH;
    // the title box carries room for descenders below its baseline: centre on the ink, not the box
    // and the kicker's capitals sit a little below the top of its line
    const inkTop = p.kicker ? kickerPx * 0.25 : 0;
    const inkH = groupH - titlePx * 0.22 - inkTop;
    // the number's ink: its digits are about 0.72 em tall, set 0.04 em below the top of its 0.8 em line
    const capTop = numPx * 0.04,
      capH = numPx * 0.72;
    const cy = H / 2;
    let groupTop: number, tx: number, textBox: number;
    if (center) {
      // number over the group, the whole stack centred on the frame both ways
      const gap1 = 44 * u;
      const total = capH + gap1 + inkH;
      const top = (H - total) / 2;
      set(P.num, 'left', `${(W - numW) / 2}px`);
      set(P.num, 'top', `${top - capTop}px`);
      groupTop = top + capH + gap1 - inkTop;
      textBox = Math.min(W * 0.8, Math.max(textW, numW));
      tx = (W - textBox) / 2;
    } else {
      // number then group in a row, inside the 10 % title-safe margin, both centred on the frame's middle
      const x0 = W * 0.1;
      set(P.num, 'left', `${x0}px`);
      set(P.num, 'top', `${cy - capH / 2 - capTop}px`);
      groupTop = cy - inkH / 2 - inkTop;
      tx = x0 + numW + gap;
      textBox = Math.min(W * 0.9 - tx, Math.max(textW, W * 0.3));
    }
    const ruleY = groupTop + kickH;
    set(P.rule, 'left', `${center ? (W - textW) / 2 : tx}px`);
    set(P.rule, 'top', `${ruleY}px`);
    set(P.rule, 'height', `${ruleH}px`);
    set(P.rule, 'width', `${Math.min(textW, textBox)}px`);
    set(P.kmask, 'left', `${tx}px`);
    set(P.kmask, 'width', `${textBox}px`);
    set(P.kmask, 'top', `${groupTop}px`);
    set(P.tmask, 'left', `${tx}px`);
    set(P.tmask, 'width', `${textBox}px`);
    set(P.tmask, 'top', `${ruleY + ruleH + titleGap}px`);
    set(P.kmask, 'textAlign', center ? 'center' : 'left');
    set(P.tmask, 'textAlign', center ? 'center' : 'left');
    set(P.kicker, 'lineHeight', '1.2');
    set(P.title, 'whiteSpace', 'nowrap');

    const s0 = p.start;
    const landed = s0 + 1.3;
    const out = leaveAt(ctx, landed, p.hold, 0.5);
    stageAt(P.stage, null, t, p.start, landed, out, false, p.focus, u, ctx);
    const l = p.exit && t > out ? clamp(ctx.ease(LEAVE, t - out, 0.5)) : 0;

    // the number hits from in front: big and soft, then sharp, with a small give
    const hit = clamp(ctx.ease(HIT, t - s0));
    const give = t - s0 > HIT.dur * 0.6 ? 1 - 0.05 * (1 - clamp(ctx.ease(ARRIVE, t - s0 - HIT.dur * 0.6))) : 1;
    set(P.num, 'transform', `translateX(${(-l * 120 * u).toFixed(2)}px) scale(${(mix(2.6, 1, hit) * give).toFixed(4)})`);
    set(P.num, 'opacity', (clamp((t - s0) / 0.06) * (1 - l)).toFixed(3));
    set(P.num, 'filter', hit < 0.999 ? `blur(${((1 - hit) * 18 * u).toFixed(2)}px)` : '');
    // the rule draws out from the number
    const r = clamp(ctx.ease(DRAW, t - s0 - 0.25)) * (1 - l);
    set(P.rule, 'transformOrigin', center ? 'center' : 'left center');
    set(P.rule, 'transform', `scaleX(${r.toFixed(4)})`);
    // the kicker and title rise out of their masks, a beat apart
    const k = clamp(ctx.ease(GROW, t - s0 - 0.4, 0.8));
    set(P.kicker, 'transform', `translateY(${((1 - k) * 110 + l * -110).toFixed(2)}%)`);
    set(P.kicker, 'opacity', clamp(ctx.ease(FADE, t - s0 - 0.4)).toFixed(3));
    const tt = clamp(ctx.ease(GROW, t - s0 - 0.5, 0.9));
    set(P.title, 'transform', `translateY(${((1 - tt) * 110 - l * 110).toFixed(2)}%)`);
    set(P.title, 'opacity', clamp(ctx.ease(FADE, t - s0 - 0.5)).toFixed(3));
    set(P.kmask, 'display', p.kicker ? '' : 'none');
  }
}
