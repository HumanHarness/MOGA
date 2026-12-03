// <type-writer>: text typed a character at a time, as a person types it. Every character has its place from the first
// frame (untyped ones are laid out but hidden), so the line never shifts as it grows, and the caret is a zero-width
// mark right after the last typed character: it hugs the glyph, with no gap before it, in any script. The rhythm is a
// person's (a little uneven, a pause after a space or a stop), seeded so every render is the same; each character
// shows at once (full strength three frames later) and the caret stays solid while typing, then blinks. It can sit on its own, in a search
// field or on a terminal line, and leaves by erasing backwards, fading, or not at all.
import { FADE, LEAVE, baseCss, charsOf, clamp, h, hash, isCjk, leaveAt, mix, readTime, scaleOf, set, type Ctx } from './kinetic.ts';

type Props = {
  text: string;
  look: 'plain' | 'field' | 'terminal';
  cps: number;
  size: number;
  align: 'center' | 'left';
  start: number;
  hold: number;
  exit: 'erase' | 'fade' | 'none';
  focus: number;
};

/** Seconds from the start of typing to each character's keystroke: 1/cps on average, 0.7–1.3 of that at random
 * (seeded), and a beat longer after a space or a stop. */
export function keystrokes(text: string, cps: number): number[] {
  const chars = charsOf(text);
  const beat = 1 / clamp(cps || 14, 4, 40);
  const at: number[] = [];
  let t = 0;
  chars.forEach((c, i) => {
    at.push(t);
    const prev = chars[i];
    const pause = /[.,!?;:。，！？；：、]/.test(prev ?? '') ? 2.6 : /\s/.test(prev ?? '') ? 1.35 : 1;
    t += beat * (0.7 + 0.6 * hash(i, chars.length)) * (i === chars.length - 1 ? 1 : pause);
  });
  return at;
}

/** How many characters show at time s after typing began (erasing counts back down). */
export function typedAt(at: number[], s: number): number {
  let n = 0;
  while (n < at.length && at[n]! <= s + 1e-9) n++;
  return n;
}

const ICON = `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>`;

export default class TypeWriter extends HTMLElement {
  private p?: { block: HTMLElement; box: HTMLElement; text: HTMLElement; chars: HTMLElement[]; caret: HTMLElement; mark: HTMLElement };
  private shown = '';

  build(p: Props) {
    const chars = charsOf(p.text).map((c) => h('span', 'c', c));
    const bar = h('span', 'bar');
    const caret = h('span', 'caret', bar);
    const text = h('span', 'text', ...chars);
    const mark = h('span', 'mark');
    if (p.look === 'field') mark.innerHTML = ICON;
    else if (p.look === 'terminal') mark.textContent = '›';
    const box = h('div', 'box', ...(p.look === 'plain' ? [] : [mark]), text);
    const block = h('div', 'block', box);
    this.dataset.look = p.look;
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('type-writer') +
          `
        type-writer .block { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; padding: 0 10%; }
        type-writer[data-align=center] .block { align-items: center; }
        type-writer[data-align=left] .block { align-items: flex-start; }
        type-writer .box { display: flex; align-items: center; gap: 0.5em; max-width: 100%; }
        type-writer .text { white-space: pre-wrap; font-weight: 700; line-height: 1.2; letter-spacing: -0.01em; text-align: left; }
        type-writer .c { visibility: hidden; }
        type-writer .caret { display: inline-block; position: relative; width: 0; height: 1em; vertical-align: -0.12em; }
        type-writer .bar { position: absolute; left: 0.04em; top: 0; bottom: 0; width: 0.07em; border-radius: 0.04em; background: var(--md-sys-color-primary); }
        type-writer .mark { display: flex; color: var(--md-sys-color-on-surface-variant); flex: none; }
        type-writer[data-look=field] .box { min-width: 12em; padding: 0.55em 1.1em 0.55em 0.9em; border-radius: var(--md-sys-shape-corner-full); background: var(--md-sys-color-surface-container-high); }
        type-writer[data-look=field] .text { font-weight: 500; }
        type-writer[data-look=terminal] .box { padding: 0.7em 1.1em; border-radius: var(--md-sys-shape-corner-large); background: var(--md-sys-color-inverse-surface); color: var(--md-sys-color-inverse-on-surface); }
        type-writer[data-look=terminal] .text, type-writer[data-look=terminal] .mark { font-family: ui-monospace, 'JetBrains Mono', Menlo, monospace; font-weight: 500; letter-spacing: 0; }
        type-writer[data-look=terminal] .mark { color: var(--md-sys-color-inverse-primary); }
        type-writer[data-theme=dark][data-look=terminal] .box { background: var(--md-sys-color-surface-container-highest); color: var(--md-sys-color-on-surface); }
        type-writer[data-theme=dark][data-look=terminal] .mark { color: var(--md-sys-color-primary); }
        type-writer[data-theme=dark][data-look=terminal] .bar { background: var(--md-sys-color-primary); }
        type-writer[data-look=terminal] .bar { width: 0.55em; left: 0.02em; opacity: 0.85; background: var(--md-sys-color-inverse-primary); }
      `,
      ),
      block,
    );
    this.p = { block, box, text, chars, caret, mark };
    this.shown = JSON.stringify([p.text, p.look]);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify([p.text, p.look])) this.build(p);
    const { block, box, text, chars, caret } = this.p!;
    const k = scaleOf(ctx);
    this.dataset.align = p.align;
    // a terminal stays a dark line in both themes
    this.dataset.theme = ctx.theme;
    set(this, 'fontSize', `${k}px`);
    const size = p.size > 0 ? p.size : p.look === 'plain' ? ([...p.text].length * (isCjk(p.text) ? 1.8 : 1) <= 24 ? 96 : 72) : 64;
    set(box, 'fontSize', `${size}em`);

    // the box (a field or a terminal line) comes in first, then the typing starts
    const boxIn = p.look === 'plain' ? 0 : 0.35;
    const s0 = p.start + boxIn;
    const at = keystrokes(p.text, p.cps);
    const typedEnd = s0 + (at[at.length - 1] ?? 0) + 1 / clamp(p.cps || 14, 4, 40);
    const out = leaveAt(ctx, typedEnd, p.hold, readTime(p.text), p.exit === 'erase' ? Math.min(1.2, at.length * 0.03 + 0.3) : 0.4);
    const leaving = p.exit !== 'none' ? t - out : -1;

    // erasing runs backwards at about three times the typing speed, as a held backspace does
    let shown = typedAt(at, t - s0);
    if (p.exit === 'erase' && leaving > 0) shown = Math.max(0, chars.length - Math.floor(leaving / 0.03));
    const fade = 3 / (ctx.fps || 30);
    chars.forEach((c, i) => {
      const on = i < shown;
      set(c, 'visibility', on ? 'visible' : 'hidden');
      // each character shows at half strength on its keystroke and is full three frames later (never so faint it
      // reads as a gap before the caret)
      set(c, 'opacity', on && !(leaving > 0) ? (0.5 + 0.5 * clamp((t - s0 - at[i]!) / fade)).toFixed(3) : on ? '1' : '0');
    });
    // the caret sits right after the last shown character (inside the text, so it wraps with it)
    const after = shown > 0 ? chars[shown - 1]! : null;
    if (after ? after.nextSibling !== caret : text.firstChild !== caret) {
      if (after) after.after(caret);
      else text.prepend(caret);
    }
    // solid while typing (and a beat after each keystroke), then a 1.06 s blink, hard on and off
    const sinceKey = shown > 0 && shown <= at.length ? t - s0 - at[shown - 1]! : t - s0;
    const typing = (t >= s0 && shown < chars.length) || sinceKey < 0.5;
    const blinkOn = typing || Math.floor((t - s0) / 0.53) % 2 === 0;
    const caretGone = p.exit === 'erase' ? leaving > 0 && shown === 0 && leaving > chars.length * 0.03 + 0.25 : false;
    set(caret, 'opacity', blinkOn && !caretGone && t >= p.start + boxIn * 0.5 ? '1' : '0');

    // the box arrives (rises and fades) and, unless it erases, leaves by fading down
    const a = clamp(ctx.ease(FADE, t - p.start));
    const l = leaving > 0 && p.exit === 'fade' ? clamp(ctx.ease(LEAVE, leaving)) : 0;
    const gone = p.exit === 'erase' && leaving > 0 ? clamp(ctx.ease(LEAVE, leaving - chars.length * 0.03 - 0.1)) : 0;
    set(box, 'opacity', (a * (1 - l) * (p.look === 'plain' ? 1 : 1 - gone)).toFixed(3));
    set(box, 'transform', `translateY(${((1 - ctx.ease(FADE, t - p.start)) * 0.3 + l * 0.2).toFixed(3)}em)`);

    const f = clamp(p.focus);
    set(block, 'transform', `scale(${mix(0.94, 1, f).toFixed(5)})`);
    set(block, 'opacity', mix(0.3, 1, f).toFixed(3));
    set(block, 'filter', f < 0.999 ? `blur(${((1 - f) * 10 * k).toFixed(2)}px)` : '');
  }
}
