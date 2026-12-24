// <marker-text> (examples/callouts/components/marker-text): a line of text, then a hand marks the words that matter,
// one after another: a highlighter sweeps behind them, a pen underlines them, loops a circle round them, or strikes them
// through. The strokes wobble like a hand's (the same every render, from `hash`). Keyframe `focus` to push it back.
// Sizes are at 1080p (1em = 1px), in a 1920 × 1080 box centred where it is placed, the line 1536 px wide.
//
// The stage takes the marks as one string ("once, everywhere"); the converter passes them as a list (`listed` in
// engine/convert.ts), and `spanOf("line", marks, i)` reads where mark i falls in the line (each found after the last),
// as the stage reads its span. As the band sweeps under a word, the stage mixes the word's colour toward the band's
// ink; here a copy of the line in that ink, shown inside the band, fades in with it. The stage's start is `delay`. The
// line rises in `delay` seconds in, the first mark 0.55 s later and the next `gap` seconds apart, each taking longer
// over a longer word; it holds 1.5 s at least (or `hold` seconds) and leaves so it is gone at the element's end.
import MarkerTextStage from './marker-text/stage.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3.5}};

export const params = {
  text: { type: 'string', default: 'Edit once, ship everywhere', group: 'Text', translate: true },
  marks: { type: 'list', default: ['once', 'everywhere'], group: 'Text', translate: true },
  style: { type: 'string', default: 'highlight', group: 'Look' },
  size: { type: 'number', default: 0, min: 0, group: 'Look' },
  align: { type: 'string', default: 'center', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  gap: { type: 'number', default: 0.6, min: 0.2, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
};

export default function MarkerText() {
  const fs = size > 0 ? size : len(text) <= 16 ? 150 : len(text) <= 28 ? 120 : len(text) <= 44 ? 92 : 72;
  const each = max(0.2, gap);
  const landed = delay + 0.55 + each * max(0, marks.length - 1) + 0.8;
  const leave = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
  const l = exit > 0 && t > leave ? clamp(ease('in(3)', t - leave, 0.4), 0, 1) : 0;
  const drift = clamp((t - landed) / max(1, leave - landed + 1), 0, 1);
  // the line rises in first; the bands ride with it
  const rise = (1 - clamp(ease('out(4)', t - delay, 0.8), 0, 1)) * 0.25 * fs;
  const top = -(align === 'left' ? size('line-left').h : size('line').h) / 2;
  return (
    <Group id="root">
      <MarkerTextStage
        id="stage"
        align={align}
        blur={(1 - clamp(focus, 0, 1)) * 10}
        delay={delay}
        exit={exit}
        gap={gap}
        hold={hold}
        marks={marks}
        opacity={(0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l)}
        scale={(1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1))}
        size={size}
        style={style}
        text={text}
        y={54 + l * 40}
      />
    </Group>
  );
}
