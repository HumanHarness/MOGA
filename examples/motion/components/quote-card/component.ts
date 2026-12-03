// <quote-card>: a quote set as the one thing on screen. A large opening mark settles in, the words arrive in reading order
// (characters in Chinese), each rising a little and sharpening from a soft blur, and the attribution follows once the
// last word lands. It holds for the time it takes to read at an easy pace. `mark` names the words that matter: a
// an underline in the accent colour sweeps under them (and they take its colour) once the quote has landed, or as `highlight` is keyframed.
import { ARRIVE, DRAW, FADE, LEAVE, SETTLE, baseCss, clamp, h, isCjk, leaveAt, mix, readTime, scaleOf, set, staggerOf, unitsOf, type Ctx } from './motion.ts';

type Props = { text: string; by: string; mark: string; start: number; hold: number; exit: boolean; highlight: number; focus: number };

export default class QuoteCard extends HTMLElement {
  private p?: {
    block: HTMLElement;
    body: HTMLElement;
    glyph: HTMLElement;
    units: HTMLElement[];
    marked: HTMLElement | null;
    by: HTMLElement;
    dash: HTMLElement;
  };
  private shown = '';

  build(p: Props) {
    const body = h('div', 'body');
    const units: HTMLElement[] = [];
    // the marked words sit in one span, so the underline runs under them across a line break
    const i = p.mark ? p.text.indexOf(p.mark) : -1;
    const parts = i >= 0 ? [p.text.slice(0, i), p.mark, p.text.slice(i + p.mark.length)] : [p.text];
    let marked: HTMLElement | null = null;
    parts.forEach((part, j) => {
      const host = j === 1 ? (marked = h('span', 'hl')) : body;
      for (const u of unitsOf(part)) {
        if (/^\s+$/.test(u)) host.append(' ');
        else {
          const e = h('span', 'u', u);
          units.push(e);
          host.append(e);
        }
      }
      if (j === 1) body.append(marked!);
    });
    const glyph = h('div', 'glyph', isCjk(p.text) ? '「' : '“');
    const dash = h('span', 'dash');
    const by = h('div', 'by', dash, h('span', '', p.by));
    const block = h('div', 'block', glyph, body, ...(p.by ? [by] : []));
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('quote-card') +
          `
        quote-card .block { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; align-items: center; padding: 0 14%; }
        quote-card .glyph { font-size: 220em; font-weight: 800; line-height: 0.6; height: 0.42em; color: var(--md-sys-color-primary); margin-bottom: 0.08em; }
        quote-card .body { font-weight: 650; line-height: 1.24; letter-spacing: -0.012em; text-align: center; text-wrap: balance; }
        quote-card .hl { background-image: linear-gradient(var(--md-sys-color-primary), var(--md-sys-color-primary)); background-repeat: no-repeat;
          background-position: 0 100%; -webkit-box-decoration-break: clone; box-decoration-break: clone; padding-bottom: 0.04em; }
        quote-card .by { display: flex; align-items: center; gap: 18em; margin-top: 52em; font-size: 1em; }
        quote-card .by span:last-child { font-size: 34em; font-weight: 500; color: var(--md-sys-color-on-surface-variant); }
        quote-card .dash { width: 48em; height: 4em; border-radius: var(--md-sys-shape-corner-full); background: var(--md-sys-color-outline); }
      `,
      ),
      block,
    );
    this.p = { block, body, glyph, units, marked, by, dash };
    this.shown = JSON.stringify([p.text, p.by, p.mark]);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify([p.text, p.by, p.mark])) this.build(p);
    const { block, body, glyph, units, marked, by, dash } = this.p!;
    const k = scaleOf(ctx);
    set(this, 'fontSize', `${k}px`);
    const n = [...p.text].length;
    set(body, 'fontSize', `${n <= 40 ? 76 : n <= 90 ? 60 : 48}em`);

    const cjk = isCjk(p.text);
    // reading order, a little slower than a title: a quote is read as it arrives, so it may take up to 2 s
    const each = staggerOf(units.length, cjk, 2);
    const s0 = p.start;
    const tWords = s0 + 0.2;
    const wordsIn = tWords + each * Math.max(0, units.length - 1) + ARRIVE.dur * 0.6;
    const tBy = wordsIn;
    const tMark = wordsIn + 0.15;
    const landed = p.by ? tBy + ARRIVE.dur : wordsIn;
    const out = leaveAt(ctx, landed, p.hold, readTime(`${p.text} ${p.by}`), 0.45);
    const leaving = p.exit ? t - out : -1;
    const gone = leaving > 0 ? ctx.ease(LEAVE, leaving) : 0;

    // opening mark: settles from 0.7 on the spring, fades in
    const g = ctx.ease(SETTLE, t - s0);
    set(glyph, 'transform', `scale(${mix(0.7, 1, g).toFixed(4)})`);
    set(glyph, 'opacity', clamp(ctx.ease(FADE, t - s0) - gone).toFixed(3));

    // words: rise 0.3 em and sharpen from a 0.12 em blur, in reading order
    units.forEach((u, i) => {
      const s = t - tWords - i * each;
      const r = ctx.ease(ARRIVE, s);
      set(u, 'transform', `translateY(${((1 - r) * 0.3).toFixed(3)}em)`);
      set(u, 'opacity', clamp(ctx.ease(FADE, s)).toFixed(3));
      set(u, 'filter', r < 0.98 ? `blur(${((1 - r) * 0.12).toFixed(3)}em)` : '');
    });

    // the underline sweeps under the marked words once the quote has landed (or follows highlight when it is keyed)
    if (marked) {
      const sweep = p.highlight >= 0 ? clamp(p.highlight) : clamp(ctx.ease(DRAW, t - tMark));
      set(marked, 'backgroundSize', `${(sweep * 100).toFixed(2)}% 0.09em`);
      // the marked words take the accent colour as the line runs under them
      set(marked, 'color', `color-mix(in srgb, var(--md-sys-color-primary) ${(sweep * 100).toFixed(1)}%, var(--md-sys-color-on-surface))`);
    }

    // attribution: the dash draws, the name fades up beside it
    if (p.by) {
      const d = ctx.ease(DRAW, t - tBy);
      set(dash, 'transformOrigin', 'right');
      set(dash, 'transform', `scaleX(${clamp(d).toFixed(4)})`);
      const a = ctx.ease(ARRIVE, t - tBy - 0.12);
      const name = by.lastElementChild as HTMLElement;
      set(name, 'opacity', clamp(ctx.ease(FADE, t - tBy - 0.12)).toFixed(3));
      set(name, 'transform', `translateX(${((1 - a) * -0.4).toFixed(3)}em)`);
    }

    // leaving: the whole quote lifts a little and fades, faster than it came; focus pushes it back
    const f = clamp(p.focus);
    set(block, 'transform', `translateY(${(-gone * 24 * k).toFixed(2)}px) scale(${mix(0.94, 1, f).toFixed(4)})`);
    set(block, 'opacity', (mix(0.3, 1, f) * (1 - gone)).toFixed(3));
    set(block, 'filter', f < 0.999 ? `blur(${((1 - f) * 10 * k).toFixed(2)}px)` : '');
  }
}
