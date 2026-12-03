// <word-swap>: a line that stays put while one word in it keeps changing ("Make it faster / clearer / yours"). The
// lead and trail enter once; the slot rolls each new word up out of a mask as the old one leaves through the top,
// and the slot's width follows the word on a spring so the line closes around it. On a pill (`look: pill`) the
// container stretches and shrinks with the word. It swaps every `every` seconds, or keyframe `index` (0, 1, 2 …)
// to land each word on a beat of the voice or the music.
import {
  ARRIVE,
  FADE,
  LEAVE,
  REVEAL,
  SETTLE,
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

type Props = {
  lead: string;
  words: string[];
  trail: string;
  look: 'plain' | 'pill';
  every: number;
  index: number;
  size: number;
  align: 'center' | 'left';
  start: number;
  hold: number;
  exit: boolean;
  focus: number;
};

/** Where the slot is at time s from its first swap: [word index, progress 0–1 into the swap to the next word]. A
 * keyed index (≥ 0) wins: its whole part is the word, its fraction the swap under way. */
export function slotAt(s: number, every: number, n: number, index: number, swapDur: number): [number, number] {
  if (n <= 1) return [0, 0];
  if (index >= 0) {
    const i = Math.min(n - 1, Math.floor(index));
    return [i, i >= n - 1 ? 0 : index - i];
  }
  if (s < every) return [0, 0];
  const step = Math.floor(s / every);
  const i = Math.min(n - 1, step - 1);
  const into = s - step * every;
  return i >= n - 1 ? [n - 1, 0] : into < swapDur ? [i, into / swapDur] : [i + 1, 0];
}

export default class WordSwap extends HTMLElement {
  private p?: {
    block: HTMLElement;
    line: HTMLElement;
    leadUnits: HTMLElement[];
    trailUnits: HTMLElement[];
    slot: HTMLElement;
    pill: HTMLElement;
    words: HTMLElement[];
    sizers: HTMLElement[];
  };
  private shown = '';

  build(p: Props) {
    const unitsInto = (text: string, cls: string) => {
      const span = h('span', cls);
      const units: HTMLElement[] = [];
      for (const u of unitsOf(text)) {
        if (/^\s+$/.test(u)) span.append(u);
        else {
          const inner = h('span', 'u', u);
          units.push(inner);
          span.append(h('span', 'm', inner));
        }
      }
      return { span, units };
    };
    const lead = unitsInto(p.lead, 'lead');
    const trail = unitsInto(p.trail, 'trail');
    const words = p.words.map((w) => h('span', 'word', w));
    // the sizers hold each word at its natural width, unseen, so the slot can be measured to it
    const sizers = p.words.map((w) => h('span', 'sizer', w));
    const pill = h('span', 'pill');
    const slot = h('span', 'slot', pill, ...words, ...sizers);
    const gap = (text: string, before: boolean) =>
      !text ? '' : before ? (/\s$/.test(text) ? '' : isCjk(text) ? '' : ' ') : /^\s/.test(text) ? '' : isCjk(text) ? '' : ' ';
    const line = h('div', 'line', lead.span, gap(p.lead, true), slot, gap(p.trail, false), trail.span);
    const block = h('div', 'block', line);
    this.dataset.look = p.look;
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('word-swap') +
          `
        word-swap .block { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; padding: 0 10%; }
        word-swap[data-align=center] .block { align-items: center; text-align: center; }
        word-swap[data-align=left] .block { align-items: flex-start; text-align: left; }
        word-swap .line { font-weight: 800; line-height: 1.1; letter-spacing: -0.02em; white-space: pre; }
        word-swap .slot { position: relative; display: inline-block; vertical-align: top; height: 1.1em; overflow: hidden; padding: 0.06em 0 0.14em; margin: -0.06em 0 -0.14em; }
        word-swap .word { position: absolute; left: 0; top: 0.06em; white-space: pre; color: var(--md-sys-color-primary); will-change: transform; }
        word-swap .sizer { position: absolute; visibility: hidden; white-space: pre; }
        word-swap .pill { position: absolute; inset: 0.02em -0.28em; border-radius: var(--md-sys-shape-corner-full); background: var(--md-sys-color-primary-container); display: none; }
        word-swap[data-look=pill] .pill { display: block; }
        word-swap[data-look=pill] .word { color: var(--md-sys-color-on-primary-container); }
        word-swap[data-look=pill] .slot { overflow: visible; margin: -0.06em 0.3em -0.14em; clip-path: inset(0.02em -0.28em 0.02em -0.28em round 0.6em); }
      `,
      ),
      block,
    );
    this.p = { block, line, leadUnits: lead.units, trailUnits: trail.units, slot, pill, words, sizers };
    this.shown = JSON.stringify([p.lead, p.words, p.trail, p.look]);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify([p.lead, p.words, p.trail, p.look])) this.build(p);
    const { block, line, leadUnits, trailUnits, slot, pill, words, sizers } = this.p!;
    const k = scaleOf(ctx);
    this.dataset.align = p.align;
    set(this, 'fontSize', `${k}px`);
    const longest = p.words.reduce((a, w) => (w.length > a.length ? w : a), '');
    set(line, 'fontSize', `${fitEm(`${p.lead} ${longest} ${p.trail}`, autoSize(`${p.lead}${longest}${p.trail}`, p.size), k, line, ctx.width)}em`);

    const n = words.length;
    const every = Math.max(0.6, p.every || 1.4);
    const swapDur = Math.min(0.7, every * 0.6);
    const s0 = p.start;
    // the lead enters in reading order, the first word with it, the trail after
    const units = [...leadUnits, ...trailUnits];
    const each = staggerOf(units.length + 1, isCjk(p.lead + p.trail));
    const slotIn = s0 + each * leadUnits.length;
    const firstSwap = slotIn + REVEAL.dur * 0.6;
    const landed = firstSwap + every * Math.max(0, n - 1) + swapDur;
    const out = leaveAt(ctx, landed, p.hold, readTime(`${p.lead} ${p.words[n - 1] ?? ''} ${p.trail}`), 0.45);
    const leaving = p.exit ? t - out : -1;
    const l = leaving > 0 ? clamp(ctx.ease(LEAVE, leaving)) : 0;

    units.forEach((u, i) => {
      const at = i < leadUnits.length ? s0 + i * each : slotIn + (i - leadUnits.length + 1) * each;
      const r = ctx.ease(REVEAL, t - at);
      const lv = leaving > 0 ? clamp(ctx.ease(LEAVE, leaving - i * each * 0.25)) : 0;
      set(u, 'transform', `translateY(${((1 - r) * 105 - lv * 105).toFixed(2)}%)`);
      set(u, 'opacity', clamp(ctx.ease(FADE, t - at) - lv).toFixed(3));
    });

    // the slot: word i is in, and f of the way through the swap to word i + 1 (on a spring, so it lands with give)
    const [i, f] = slotAt(t - firstSwap, every, n, p.index, swapDur);
    const g = f > 0 ? (p.index >= 0 ? f : ctx.ease(SETTLE, f * swapDur)) : 0;
    const widthOf = (j: number) => sizers[j]?.offsetWidth ?? 0;
    const em = parseFloat(getComputedStyle(line).fontSize) || 1;
    const w = mix(widthOf(i), widthOf(Math.min(n - 1, i + 1)), clamp(g, 0, 1.08));
    set(slot, 'width', `${(w / em).toFixed(4)}em`);
    words.forEach((wd, j) => {
      let y = 120;
      let op = 0;
      if (j === i) {
        // the first word rises in with the lead; later the current one leaves through the top
        const r = t < firstSwap ? ctx.ease(REVEAL, t - slotIn) : 1;
        y = (1 - r) * 105 - clamp(g) * 105;
        op = clamp(ctx.ease(FADE, t - slotIn)) * (1 - clamp(g) * 0.6);
      } else if (j === i + 1 && f > 0) {
        y = (1 - g) * 105;
        op = clamp(ctx.ease(ARRIVE, f * swapDur, 0.3));
      }
      if (leaving > 0 && j === i) y -= clamp(ctx.ease(LEAVE, leaving - 0.05)) * 105;
      set(wd, 'transform', `translateY(${y.toFixed(2)}%)`);
      set(wd, 'opacity', op.toFixed(3));
    });
    // the pill grows in with the first word and follows the slot's width (it is the slot's own box)
    const pg = clamp(ctx.ease(SETTLE, t - slotIn + 0.1), 0, 1.1);
    set(pill, 'transform', `scaleX(${(pg * (1 - l)).toFixed(4)})`);
    set(pill, 'opacity', clamp(pg * (1 - l)).toFixed(3));

    const fo = clamp(p.focus);
    set(block, 'transform', `scale(${mix(0.94, 1, fo).toFixed(5)})`);
    set(block, 'opacity', mix(0.3, 1, fo).toFixed(3));
    set(block, 'filter', fo < 0.999 ? `blur(${((1 - fo) * 10 * k).toFixed(2)}px)` : '');
  }
}
