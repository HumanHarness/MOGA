// <keyword-captions>: spoken captions as short-video editors set them. One caption at a time, each word (each
// character in Chinese) popping in as it is said, and the words in [brackets] landing bigger, in the primary colour,
// on a highlighter that sweeps in behind them. Every word has its place from the first frame, so the caption never
// shifts as it fills. A caption starts at its cue (or right after the one before) and cuts to the next; the last one
// leaves at the element's end. Keyframe `lift` to move the captions out of the way of something at their edge.
import { FADE, LEAVE, POP, SETTLE, baseCss, clamp, h, isCjk, mix, scaleOf, set, unitsOf, type Ctx } from './kinetic.ts';

type Props = {
  lines: string[];
  cues: number[];
  pace: number;
  size: number;
  position: 'bottom' | 'center';
  lift: number;
};

type Unit = { text: string; key: boolean; space: boolean };

/** A caption's units in order: a word (a CJK character), a run of spaces, or a [bracketed] keyword kept whole. */
export function parseCaption(line: string): Unit[] {
  const out: Unit[] = [];
  for (const part of line.split(/(\[[^\]]+\])/)) {
    if (!part) continue;
    if (/^\[[^\]]+\]$/.test(part)) out.push({ text: part.slice(1, -1), key: true, space: false });
    else for (const u of unitsOf(part)) out.push({ text: u, key: false, space: /^\s+$/.test(u) });
  }
  return out;
}

/** Seconds a unit takes to say at `pace` (words a second; a CJK character counts as half a word). */
const sayOf = (u: Unit, pace: number) => (u.space ? 0 : (isCjk(u.text) ? [...u.text].length * 0.5 : 1) / pace);

/** When each caption starts and ends, in seconds from the element's start: its cue, or the end of the one before;
 * it lasts as long as its words take to say plus 0.6 s, cut at the next one. The last runs to `end`. */
export function captionSpans(lines: string[], cues: number[], pace: number, end: number): { at: number; to: number }[] {
  const spans: { at: number; to: number }[] = [];
  let t = 0;
  let last = 0;
  lines.forEach((line, i) => {
    // a cue wins (the one before is cut there); without one, a caption follows the one before once it has been said
    const cue = Number(cues[i]);
    const at = Math.max(Number.isFinite(cue) ? cue : t, last);
    last = at;
    const say = parseCaption(line).reduce((s, u) => s + sayOf(u, pace), 0);
    spans.push({ at, to: at + say + 0.6 });
    t = at + say + 0.6;
  });
  spans.forEach((s, i) => {
    const next = spans[i + 1];
    if (next) s.to = Math.min(s.to, next.at);
    else if (Number.isFinite(end) && end > s.at) s.to = Math.max(s.to, end);
  });
  return spans;
}

export default class KeywordCaptions extends HTMLElement {
  private p?: { track: HTMLElement; pages: { el: HTMLElement; units: { el: HTMLElement; mark?: HTMLElement; unit: Unit }[] }[] };
  private shown = '';

  build(p: Props) {
    const pages = p.lines.map((line) => {
      const units = parseCaption(line).map((unit) => {
        if (unit.space) return { el: h('span', 'sp', unit.text), unit };
        if (!unit.key) return { el: h('span', 'w', unit.text), unit };
        const mark = h('span', 'hl');
        return { el: h('span', 'w key', mark, h('span', 't', unit.text)), mark, unit };
      });
      return { el: h('div', 'page', ...units.map((u) => u.el)), units };
    });
    const track = h('div', 'track', ...pages.map((pg) => pg.el));
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('keyword-captions') +
          `
        keyword-captions .track { position: absolute; left: 10%; right: 10%; display: grid; justify-items: center; }
        keyword-captions[data-position=bottom] .track { bottom: 11%; }
        keyword-captions[data-position=center] .track { top: 50%; transform: translateY(-50%); }
        keyword-captions .page { grid-area: 1 / 1; text-align: center; font-weight: 800; line-height: 1.25; letter-spacing: -0.01em; white-space: pre-wrap; text-wrap: balance;
          max-width: 100%; color: var(--md-sys-color-on-surface); }
        keyword-captions .w { display: inline-block; position: relative; will-change: transform, opacity; }
        keyword-captions .key { color: var(--md-sys-color-on-primary-container); font-size: 1.18em; margin: 0 0.16em; line-height: 1.06; }
        keyword-captions .key .t { position: relative; }
        keyword-captions .hl { position: absolute; left: -0.14em; right: -0.14em; top: 0.08em; bottom: 0.02em; border-radius: 0.18em; background: var(--md-sys-color-primary-container); transform-origin: left center; }
      `,
      ),
      track,
    );
    this.p = { track, pages };
    this.shown = JSON.stringify(p.lines);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify(p.lines)) this.build(p);
    const { track, pages } = this.p!;
    const k = scaleOf(ctx);
    this.dataset.position = p.position;
    set(this, 'fontSize', `${k}px`);
    set(track, 'fontSize', `${p.size || 72}em`);
    set(track, 'translate', `0 ${(-(p.lift || 0)).toFixed(1)}em`);
    const pace = clamp(p.pace || 2.6, 1, 6);
    const spans = captionSpans(p.lines, p.cues ?? [], pace, ctx.duration);
    pages.forEach((pg, i) => {
      const span = spans[i]!;
      const on = t >= span.at && t < span.to;
      set(pg.el, 'visibility', on ? 'visible' : 'hidden');
      if (!on) return;
      // the last caption fades down as the element ends; the others cut to the next
      const last = i === pages.length - 1;
      const l = last && Number.isFinite(ctx.duration) ? clamp(ctx.ease(LEAVE, t - (span.to - 0.35))) : 0;
      set(pg.el, 'opacity', (1 - l).toFixed(3));
      let said = span.at;
      for (const u of pg.units) {
        const at = said;
        said += sayOf(u.unit, pace);
        if (u.unit.space) continue;
        const s = t - at;
        if (!u.unit.key) {
          // a word pops up a little from below as it is said
          const g = Math.max(0, ctx.ease(SETTLE, s));
          set(u.el, 'opacity', clamp(ctx.ease(FADE, s, 0.15)).toFixed(3));
          set(u.el, 'transform', `translateY(${((1 - Math.min(1, g)) * 0.25).toFixed(3)}em) scale(${mix(0.85, 1, Math.min(1.05, g)).toFixed(4)})`);
        } else {
          // a keyword (set 18 % larger) lands on a fast spring from half its size, then the highlighter sweeps in behind it
          const g = Math.max(0, ctx.ease(POP, s));
          set(u.el, 'opacity', clamp(ctx.ease(FADE, s, 0.12)).toFixed(3));
          set(u.el, 'transform', `scale(${mix(0.5, 1, g).toFixed(4)})`);
          set(u.mark!, 'transform', `scaleX(${clamp(ctx.ease({ curve: 'out(3)', dur: 0.3 }, s - 0.06)).toFixed(4)})`);
        }
      }
    });
  }
}
