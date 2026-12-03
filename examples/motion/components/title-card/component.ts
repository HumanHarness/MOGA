// <title-card>: one idea, centred (or set left). A short rule draws on, a kicker line fades up, the title rises out of
// its mask a word at a time (a character at a time in Chinese), the subtitle follows once the title has mostly
// landed. While it holds the card pushes in very slowly so the hold is never dead; it leaves in reverse, faster than it
// came. Every time is a prop, so a person retimes it without touching code; tracking and focus are keyframed.
import {
  ARRIVE,
  DRAW,
  FADE,
  LEAVE,
  REVEAL,
  baseCss,
  clamp,
  h,
  isCjk,
  leaveAt,
  maskedLine,
  mix,
  readTime,
  scaleOf,
  set,
  staggerOf,
  type Ctx,
} from './motion.ts';

type Props = {
  title: string;
  subtitle: string;
  kicker: string;
  align: 'center' | 'left';
  start: number;
  hold: number;
  exit: boolean;
  tracking: number;
  focus: number;
};

export default class TitleCard extends HTMLElement {
  private p?: {
    block: HTMLElement;
    rule: HTMLElement;
    kicker: HTMLElement;
    title: HTMLElement;
    units: HTMLElement[];
    sub: HTMLElement;
  };
  private shown = '';

  build(p: Props) {
    const { line: title, units } = maskedLine('title', p.title);
    const rule = h('div', 'rule');
    const kicker = h('div', 'kicker', p.kicker);
    const sub = h('div', 'sub', p.subtitle);
    const block = h('div', 'block', rule, ...(p.kicker ? [kicker] : []), title, ...(p.subtitle ? [sub] : []));
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('title-card') +
          `
        title-card .block { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; gap: 0; padding: 0 10%; }
        title-card[data-align=center] .block { align-items: center; text-align: center; }
        title-card[data-align=left] .block { align-items: flex-start; text-align: left; }
        title-card .rule { width: 128em; height: 8em; border-radius: var(--md-sys-shape-corner-full); background: var(--md-sys-color-primary); margin-bottom: 40em; }
        title-card .kicker { font-size: 34em; font-weight: 600; letter-spacing: 0.08em; color: var(--md-sys-color-primary); margin-bottom: 0.85em; }
        title-card .title { font-weight: 800; line-height: 1.08; letter-spacing: -0.02em; max-width: 100%; text-wrap: balance; }
        title-card .sub { font-size: 40em; font-weight: 450; line-height: 1.3; color: var(--md-sys-color-on-surface-variant); margin-top: 0.9em; max-width: 30em; text-wrap: balance; }
      `,
      ),
      block,
    );
    this.p = { block, rule, kicker, title, units, sub };
    this.shown = JSON.stringify([p.title, p.subtitle, p.kicker]);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify([p.title, p.subtitle, p.kicker])) this.build(p);
    const { block, rule, kicker, title, units, sub } = this.p!;
    const k = scaleOf(ctx);
    this.dataset.align = p.align;
    set(this, 'fontSize', `${k}px`);
    // the title's size follows its length: a few words set large, a sentence smaller
    const n = [...p.title].length;
    const size = n <= 14 ? 128 : n <= 28 ? 104 : 80;
    set(title, 'fontSize', `${size}em`);
    set(title, 'letterSpacing', `${-0.02 + (p.tracking || 0)}em`);

    // the timeline, from start: the rule draws, the kicker and title follow a beat later, the subtitle once the title
    // has mostly landed; it holds for its reading time, then leaves
    const cjk = isCjk(p.title);
    const each = staggerOf(units.length, cjk);
    const s0 = p.start;
    const tTitle = s0 + (p.kicker ? 0.28 : 0.16);
    const titleIn = tTitle + each * (units.length - 1) + REVEAL.dur * 0.7;
    const tSub = titleIn - 0.15;
    const landed = p.subtitle ? tSub + ARRIVE.dur : titleIn;
    const out = leaveAt(ctx, landed, p.hold, readTime(`${p.kicker} ${p.title} ${p.subtitle}`), 0.6);
    const hold = out - landed;
    const leaving = p.exit ? t - out : -1;

    // rule: draws out from its centre (or left edge), and back in toward the far side as it leaves
    const draw = ctx.ease(DRAW, t - s0);
    const undraw = leaving > 0 ? ctx.ease(LEAVE, leaving - 0.12) : 0;
    set(rule, 'transformOrigin', p.align === 'left' ? (undraw > 0 ? 'right' : 'left') : 'center');
    set(rule, 'transform', `scaleX(${clamp(draw - undraw).toFixed(4)})`);

    // kicker: fades up 0.4 em
    if (p.kicker) {
      const a = ctx.ease(ARRIVE, t - s0 - 0.1);
      const l = leaving > 0 ? ctx.ease(LEAVE, leaving) : 0;
      set(kicker, 'opacity', clamp(ctx.ease(FADE, t - s0 - 0.1) - l).toFixed(3));
      set(kicker, 'transform', `translateY(${((1 - a) * 0.4 - l * 0.3).toFixed(3)}em)`);
    }

    // title: each unit rises out of its mask, staggered in reading order; leaving, they slip up out of it together
    // with a quarter of the stagger, so it clears fast
    units.forEach((u, i) => {
      const r = ctx.ease(REVEAL, t - tTitle - i * each);
      const l = leaving > 0 ? ctx.ease(LEAVE, leaving - 0.04 - i * each * 0.25) : 0;
      set(u, 'transform', `translateY(${((1 - r) * 105 - l * 105).toFixed(2)}%)`);
      set(u, 'opacity', clamp(ctx.ease(FADE, t - tTitle - i * each) - l).toFixed(3));
    });

    // subtitle: rises 0.5 em and fades in; leaves first
    if (p.subtitle) {
      const a = ctx.ease(ARRIVE, t - tSub);
      const l = leaving > 0 ? ctx.ease(LEAVE, leaving + 0.06) : 0;
      set(sub, 'opacity', clamp(ctx.ease(FADE, t - tSub) - l).toFixed(3));
      set(sub, 'transform', `translateY(${((1 - a) * 0.5 - l * 0.25).toFixed(3)}em)`);
    }

    // the hold: a slow push in, 1.5 % over the hold (a sine in and out, so it never starts or stops with a jolt);
    // focus pushes the whole card back (dimmer, softer, a little smaller) so something else can take the eye
    const drift = clamp((t - titleIn) / Math.max(1, hold + 1));
    const push = 1 + 0.015 * (0.5 - Math.cos(Math.PI * drift) / 2);
    const f = clamp(p.focus);
    set(block, 'transform', `scale(${(push * mix(0.94, 1, f)).toFixed(5)})`);
    set(block, 'opacity', mix(0.3, 1, f).toFixed(3));
    set(block, 'filter', f < 0.999 ? `blur(${((1 - f) * 10 * k).toFixed(2)}px)` : '');
  }
}
