// <kinetic-line>: one headline that enters with a named effect, holds while it is read, and leaves faster than it came.
// The line is split into units (a word in Latin, a character in CJK) that move in reading order:
//   pop       each unit springs up from nothing, swinging a little past its size
//   slam      each word hits from far in front of the frame, sharp, one beat apart, with a small give on impact
//   rise      each unit rises out of its own mask
//   blur-in   the line comes into focus from a soft, wide spread, centre first
//   tracking  the letters close in from wide (on one line), slowly, and keep drifting open while it holds
//   flip      each unit flips up on its baseline, like a split-flap board
// `accent` names part of the text drawn in the primary colour. Keyframe `focus` to push it back and `tracking` to
// open it up.
import {
  DRIFT,
  FADE,
  HIT,
  LEAVE,
  POP,
  REVEAL,
  SETTLE,
  accentRange,
  autoSize,
  fitEm,
  baseCss,
  clamp,
  h,
  isCjk,
  leaveAt,
  mix,
  readTime,
  scaleOf,
  set,
  staggerOf,
  unitsOf,
  type Ctx,
} from './kinetic.ts';

type Effect = 'pop' | 'slam' | 'rise' | 'blur-in' | 'tracking' | 'flip';
type Props = {
  text: string;
  effect: Effect;
  accent: string;
  size: number;
  align: 'center' | 'left';
  start: number;
  hold: number;
  exit: boolean;
  tracking: number;
  focus: number;
};

/** Seconds between units for each effect: slam is a beat per word, tracking and blur-in move the line as one. */
function eachOf(effect: Effect, n: number, cjk: boolean): number {
  if (effect === 'slam') return n > 1 ? Math.min(cjk ? 0.09 : 0.16, 1.2 / (n - 1)) : 0;
  if (effect === 'tracking') return 0;
  if (effect === 'blur-in') return staggerOf(n, cjk, 0.35);
  if (effect === 'flip') return staggerOf(n, cjk, 0.5) * 1.2;
  if (effect === 'pop') return staggerOf(n, cjk, 0.6) * 1.6;
  return staggerOf(n, cjk);
}

/** How long one unit's entrance takes to settle, seconds. */
const LAND: Record<Effect, number> = { pop: 0.55, slam: 0.42, rise: 0.8, 'blur-in': 0.9, tracking: 1.4, flip: 0.6 };

export default class KineticLine extends HTMLElement {
  private p?: { block: HTMLElement; line: HTMLElement; units: HTMLElement[]; masks: HTMLElement[] };
  private shown = '';

  build(p: Props) {
    const [a0, a1] = accentRange(p.text, p.accent);
    const units: HTMLElement[] = [];
    const masks: HTMLElement[] = [];
    const line = h('div', 'line');
    let at = 0;
    for (const u of unitsOf(p.text)) {
      const len = [...u].length;
      if (/^\s+$/.test(u)) line.append(u);
      else {
        const inner = h('span', 'u' + (a0 >= 0 && at < a1 && at + len > a0 ? ' accent' : ''), u);
        units.push(inner);
        const mask = h('span', p.effect === 'rise' ? 'm' : 'w', inner);
        masks.push(mask);
        line.append(mask);
      }
      at += len;
    }
    const block = h('div', 'block', line);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('kinetic-line') +
          `
        kinetic-line .block { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; padding: 0 10%; }
        kinetic-line[data-align=center] .block { align-items: center; text-align: center; }
        kinetic-line[data-align=left] .block { align-items: flex-start; text-align: left; }
        kinetic-line .line { font-weight: 800; line-height: 1.08; letter-spacing: -0.02em; max-width: 100%; text-wrap: balance; white-space: pre-wrap; }
        kinetic-line .w { display: inline-block; perspective: 6em; }
      `,
      ),
      block,
    );
    this.p = { block, line, units, masks };
    this.shown = JSON.stringify([p.text, p.accent, p.effect]);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify([p.text, p.accent, p.effect])) this.build(p);
    const { block, line, units } = this.p!;
    const k = scaleOf(ctx);
    const effect = p.effect;
    this.dataset.align = p.align;
    set(this, 'fontSize', `${k}px`);
    set(line, 'fontSize', `${fitEm(p.text, autoSize(p.text, p.size), k, line, ctx.width)}em`);

    const cjk = isCjk(p.text);
    const n = units.length;
    const each = eachOf(effect, n, cjk);
    const s0 = p.start;
    const landed = s0 + each * Math.max(0, n - 1) + LAND[effect];
    const out = leaveAt(ctx, landed, p.hold, readTime(p.text), 0.5);
    const leaving = p.exit ? t - out : -1;
    const hold = Math.max(0, out - landed);

    // the order units arrive in: reading order, except blur-in which focuses from the centre out
    const mid = (n - 1) / 2;
    const order = (i: number) => (effect === 'blur-in' ? (Math.abs(i - mid) / Math.max(1, mid)) * (n - 1) : i);

    let spacing = -0.02 + (p.tracking || 0);
    units.forEach((u, i) => {
      const s = t - s0 - order(i) * each;
      // leaving: units clear together, a quarter of the stagger apart, on the same accelerating curve
      const l = leaving > 0 ? clamp(ctx.ease(LEAVE, leaving - i * each * 0.25)) : 0;
      let tf = '';
      let op = 1;
      let blur = 0;
      if (effect === 'pop') {
        const g = Math.max(0, ctx.ease(POP, s));
        op = clamp(ctx.ease(FADE, s, 0.2));
        tf = `translateY(${((1 - g) * 0.12).toFixed(3)}em) scale(${(g * (1 - l * 0.4)).toFixed(4)})`;
        op *= 1 - l;
      } else if (effect === 'slam') {
        // far in front and soft, then sharp and a touch small on impact, settling to full size on a spring
        const hit = clamp(ctx.ease(HIT, s));
        const give = s > HIT.dur * 0.5 ? 1 - 0.06 * (1 - clamp(ctx.ease(SETTLE, s - HIT.dur * 0.5))) : 1;
        tf = `scale(${(mix(3.2, 1, hit) * give * (1 + l * 0.15)).toFixed(4)})`;
        op = clamp(s / 0.06) * (1 - l);
        blur = (1 - hit) * 0.12 + l * 0.06;
      } else if (effect === 'rise') {
        const r = ctx.ease(REVEAL, s);
        tf = `translateY(${((1 - r) * 105 - l * 105).toFixed(2)}%)`;
        op = clamp(ctx.ease(FADE, s)) * (1 - l * 0.5);
      } else if (effect === 'blur-in') {
        const r = clamp(ctx.ease(REVEAL, s, 0.9));
        op = clamp(ctx.ease(FADE, s, 0.6)) * (1 - l);
        blur = (1 - r) * 0.18 + l * 0.12;
        tf = `scale(${mix(1.06, 1, r).toFixed(4)})`;
      } else if (effect === 'tracking') {
        op = clamp(ctx.ease(FADE, s, 0.8)) * (1 - l);
        blur = l * 0.08;
      } else if (effect === 'flip') {
        const r = ctx.ease(SETTLE, s);
        const deg = (1 - r) * -95 + l * 95;
        tf = `rotateX(${deg.toFixed(2)}deg)`;
        op = clamp(ctx.ease(FADE, s, 0.25)) * (1 - l);
      }
      set(u, 'transformOrigin', effect === 'flip' ? '50% 85%' : effect === 'pop' ? '50% 80%' : '50% 50%');
      set(u, 'transform', tf);
      set(u, 'opacity', clamp(op).toFixed(3));
      set(u, 'filter', blur > 0.001 ? `blur(${blur.toFixed(3)}em)` : '');
    });

    if (effect === 'tracking') {
      // the letters close in from 0.6 em apart, slowly, then keep opening a little while it holds; leaving, they open
      // again as they fade
      const close = ctx.ease(DRIFT, t - s0);
      const drift = clamp((t - landed) / Math.max(1, hold + 1));
      const l = leaving > 0 ? clamp(ctx.ease(LEAVE, leaving)) : 0;
      spacing += mix(0.35, 0, clamp(close)) + 0.025 * (0.5 - Math.cos(Math.PI * drift) / 2) + l * 0.2;
    } else if (effect === 'blur-in') {
      const r = clamp(ctx.ease(REVEAL, t - s0, 1.1));
      spacing += (1 - r) * 0.3;
    }
    set(line, 'letterSpacing', `${spacing.toFixed(4)}em`);
    // letter spacing also trails the last letter: pad the start by as much so a centred line stays centred
    set(line, 'paddingLeft', p.align === 'center' && spacing > 0 ? `${spacing.toFixed(4)}em` : '');
    set(line, 'whiteSpace', effect === 'tracking' ? 'pre' : '');

    // the hold: a slow push in, 1.5 % over the hold (a sine in and out); focus pushes the whole line back
    const drift = clamp((t - landed) / Math.max(1, hold + 1));
    const push = 1 + 0.015 * (0.5 - Math.cos(Math.PI * drift) / 2);
    const f = clamp(p.focus);
    set(block, 'transform', `scale(${(push * mix(0.94, 1, f)).toFixed(5)})`);
    set(block, 'opacity', mix(0.3, 1, f).toFixed(3));
    set(block, 'filter', f < 0.999 ? `blur(${((1 - f) * 10 * k).toFixed(2)}px)` : '');
  }
}
