// <subtitle-track>: subtitles as a broadcaster sets them. One line at a time, centred at the foot (or head) of the
// title-safe area on a plate that reads over any picture (always light words on a dark plate, in either theme), cut on and off with the speech: subtitles do not animate,
// the eye has to be reading the words, not watching them arrive. A line starts at its cue (or right after the line
// before), stays at least its reading time where the next line allows, and never overlaps it. Keyframe `lift` to
// raise the track out of the way of something at the foot of the frame, such as a lower third.
import { baseCss, clamp, h, readTime, scaleOf, set, type Ctx } from './motion.ts';

type Props = { lines: string[]; cues: number[]; size: number; position: 'bottom' | 'top'; lift: number };

/** When each line shows and goes, in seconds from the element's start: a cue keeps its time, a line without one
 * follows the last; each stays its reading time, cut two frames before the next one. */
export function spans(lines: string[], cues: number[], fps: number): { at: number; to: number }[] {
  const gap = 2 / fps;
  const out: { at: number; to: number }[] = [];
  let t = 0;
  lines.forEach((text, i) => {
    const cue = Number(cues[i]);
    const at = Math.max(Number.isFinite(cue) ? cue : t, t);
    out.push({ at, to: at + readTime(text) });
    t = at + readTime(text) + gap;
  });
  out.forEach((s, i) => {
    const next = out[i + 1];
    if (next && s.to > next.at - gap) s.to = next.at - gap;
  });
  return out;
}

export default class SubtitleTrack extends HTMLElement {
  private p?: { track: HTMLElement; plates: HTMLElement[] };
  private shown = '';

  build(p: Props) {
    const plates = p.lines.map((l) => h('div', 'plate', h('span', '', l)));
    const track = h('div', 'track', ...plates);
    this.replaceChildren(
      h(
        'style',
        '',
        baseCss('subtitle-track') +
          `
        subtitle-track .track { position: absolute; left: 7%; right: 7%; display: grid; justify-items: center; }
        subtitle-track[data-position=bottom] .track { bottom: 7%; }
        subtitle-track[data-position=top] .track { top: 7%; }
        subtitle-track .plate { grid-area: 1 / 1; align-self: end; max-width: 100%; padding: 0.18em 0.6em 0.22em; border-radius: var(--md-sys-shape-corner-small);
          background: color-mix(in srgb, var(--md-sys-color-scrim) 74%, transparent);
          font-weight: 550; line-height: 1.3; text-align: center; text-wrap: balance; display: none; }
        subtitle-track[data-position=top] .plate { align-self: start; }
      `,
      ),
      track,
    );
    this.p = { track, plates };
    this.shown = JSON.stringify(p.lines);
  }

  renderAt(t: number, p: Props, ctx: Ctx) {
    if (this.shown !== JSON.stringify(p.lines)) this.build(p);
    const { track, plates } = this.p!;
    const k = scaleOf(ctx);
    this.dataset.position = p.position;
    set(this, 'fontSize', `${k}px`);
    set(track, 'fontSize', `${clamp(p.size || 40, 24, 72)}em`);
    // the words are always light on the dark plate: the lightest surface in a light theme, on-surface in a dark one
    set(track, 'color', `var(--md-sys-color-${ctx.theme === 'dark' ? 'on-surface' : 'surface-container-lowest'})`);
    set(track, 'transform', `translateY(${((p.position === 'top' ? 1 : -1) * (p.lift || 0) * k).toFixed(2)}px)`);
    // cut on, cut off, on whole frames
    const f = Math.round(t * ctx.fps) / ctx.fps;
    spans(p.lines, p.cues ?? [], ctx.fps || 30).forEach((s, i) => set(plates[i]!, 'display', f >= s.at && f < s.to ? 'block' : 'none'));
  }
}
