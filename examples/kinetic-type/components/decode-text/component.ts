// <decode-text>: a line that resolves out of scrambled glyphs, as a terminal or a spy-film readout decodes a message.
// Each character starts scrambling on a wave, cycles through glyphs (a new one every other frame, seeded, so every
// render is the same), then locks on its real letter with a brief flash of the primary colour. Every character keeps
// the width of its real glyph from the first frame (the scramble is drawn over it), so the line never jitters. It
// leaves by scrambling back out, faster.
import { FADE, LEAVE, autoSize, baseCss, fitEm, charsOf, clamp, h, hash, isCjk, leaveAt, mix, readTime, scaleOf, set, type Ctx } from './kinetic.ts';

type Props = {
  text: string;
  glyphs: 'auto' | 'latin' | 'digits' | 'symbols' | 'cjk';
  order: 'left' | 'center' | 'random';
  font: 'mono' | 'sans';
  size: number;
  align: 'center' | 'left';
  start: number;
  dur: number;
  hold: number;
  exit: boolean;
  focus: number;
};

const SETS: Record<string, string> = {
  latin: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  digits: '0123456789',
  symbols: '!<>-_\\/[]{}=+*^?#%&$@',
  cjk: '永字八法山水日月风云光影声色天地人和动静开合',
};

/** When each character locks, as a fraction 0–1 of the decode: in reading order, from the centre out, or shuffled. */
export function lockOrder(n: number, order: Props['order']): number[] {
  const out: number[] = [];
  const mid = (n - 1) / 2;
  for (let i = 0; i < n; i++) {
    const f = order === 'center' ? Math.abs(i - mid) / Math.max(1, mid) : order === 'random' ? hash(i, n + 7) : i / Math.max(1, n - 1);
    out.push(f);
  }
  return out;
}

export default class DecodeText extends HTMLElement {
  private p?: { block: HTMLElement; line: HTMLElement; cells: { real: HTMLElement; glyph: HTMLElement; space: boolean }[] };
  private shown = '';

  build(p: Props) {
    const cells = charsOf(p.text).map((c) => {
      const real = h('span', 'r', c);
      const glyph = h('span', 'g');
      return { real, glyph, space: /\s/.test(c), cell: h('span', 'cell', real, glyph) };
    });
    // a word's characters stay together: the line only wraps at spaces
    const parts: HTMLElement[] = [];
    let word: HTMLElement | null = null;
    for (const c of cells) {
      if (c.space || isCjk(c.real.textContent ?? '')) {
        word = null;
        parts.push(c.cell);
      } else {
        if (!word) parts.push((word = h('span', 'word')));
        word.append(c.cell);
      }
    }
    const line = h('div', 'line', ...parts);
    const block = h('div', 'block', line);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('decode-text') +
          `
        decode-text .block { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; padding: 0 10%; }
        decode-text[data-align=center] .block { align-items: center; text-align: center; }
        decode-text[data-align=left] .block { align-items: flex-start; text-align: left; }
        decode-text .line { font-weight: 700; line-height: 1.15; letter-spacing: 0.02em; white-space: pre-wrap; max-width: 100%; }
        decode-text[data-font=mono] .line { font-family: ui-monospace, 'JetBrains Mono', Menlo, monospace; font-weight: 600; letter-spacing: 0.04em; }
        decode-text .cell { position: relative; display: inline-block; }
        decode-text .word { white-space: nowrap; }
        decode-text .g { position: absolute; left: 50%; top: 0; transform: translateX(-50%); color: var(--md-sys-color-primary); white-space: pre; }
      `,
      ),
      block,
    );
    this.p = { block, line, cells };
    this.shown = JSON.stringify([p.text]);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify([p.text])) this.build(p);
    const { block, line, cells } = this.p!;
    const k = scaleOf(ctx);
    this.dataset.align = p.align;
    this.dataset.font = p.font;
    set(this, 'fontSize', `${k}px`);
    set(line, 'fontSize', `${fitEm(p.text, autoSize(p.text, p.size) * (p.font === 'mono' ? 0.8 : 1), k, line, ctx.width)}em`);

    const set_ = SETS[p.glyphs === 'auto' ? (isCjk(p.text) ? 'cjk' : 'latin') : p.glyphs]!;
    const pool = [...set_];
    const n = cells.length;
    const dur = Math.max(0.3, p.dur || 1.2);
    const lock = lockOrder(n, p.order);
    const s0 = p.start;
    const landed = s0 + dur + 0.25;
    const out = leaveAt(ctx, landed, p.hold, readTime(p.text), 0.45);
    const leaving = p.exit ? t - out : -1;
    // a new glyph every other frame: fast enough to read as noise, slow enough not to flicker into grey
    const tick = Math.floor((ctx.frame ?? Math.round(t * (ctx.fps || 30))) / 2);

    cells.forEach((c, i) => {
      if (c.space) return;
      // scrambling starts on a wave 30 % of the decode ahead of locking, so the line fills with noise first
      const lockAt = s0 + 0.3 * dur + lock[i]! * 0.7 * dur;
      const appear = s0 + lock[i]! * 0.3 * dur;
      // leaving, characters scramble again in the same order, three times as fast, then fade
      const unlockAt = out + lock[i]! * 0.25;
      const scrambling = (t >= appear && t < lockAt) || (leaving > 0 && t >= unlockAt);
      const locked = t >= lockAt && !(leaving > 0 && t >= unlockAt);
      if (scrambling) c.glyph.textContent = pool[Math.floor(hash(i, tick) * pool.length)]!;
      set(c.glyph, 'visibility', scrambling ? 'visible' : 'hidden');
      set(c.real, 'visibility', locked ? 'visible' : 'hidden');
      // the scramble fades in as it starts; a locked letter flashes primary and settles to on-surface over 0.3 s
      set(c.glyph, 'opacity', scrambling ? clamp(ctx.ease(FADE, t - appear, 0.2) * 0.75).toFixed(3) : '0');
      const flash = locked ? clamp(1 - (t - lockAt) / 0.3) : 0;
      set(c.real, 'color', flash > 0.01 ? `color-mix(in srgb, var(--md-sys-color-primary) ${(flash * 100).toFixed(0)}%, var(--md-sys-color-on-surface))` : '');
    });
    const l = leaving > 0 ? clamp(ctx.ease(LEAVE, leaving - 0.25 - 0.05)) : 0;
    set(line, 'opacity', (1 - l).toFixed(3));

    const f = clamp(p.focus);
    set(block, 'transform', `scale(${mix(0.94, 1, f).toFixed(5)})`);
    set(block, 'opacity', mix(0.3, 1, f).toFixed(3));
    set(block, 'filter', f < 0.999 ? `blur(${((1 - f) * 10 * k).toFixed(2)}px)` : '');
  }
}
