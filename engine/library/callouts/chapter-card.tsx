// <chapter-card> (examples/callouts/components/chapter-card): a section break. The chapter number hits hard and huge in
// the primary colour, a rule draws out from it, and the kicker and title rise out of their masks beside it (or under
// it, centred); it holds with a slow push and leaves to the left. Sizes are at 1080p (1em = 1px), in a 1920 × 1080 box
// centred where it is placed.
//
// The stage uppercases the kicker with CSS; here the converter passes it uppercased (`valued` in engine/convert.ts).
// Each expression repeats the card's timeline: the number hits `delay` seconds in, the rule draws 0.25 s later, the
// kicker and title rise 0.4 and 0.5 s in; it holds 1.5 s at least (or `hold` seconds) and leaves so it is gone at
// the element's end. The layout comes from the type sizes and the words as the stage measures them (on a canvas:
// without letter spacing or tabular figures, `measures`).
import ChapterCardStage from './chapter-card/stage.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3.5}};

export const params = {
  number: { type: 'string', default: '02', group: 'Text', translate: true },
  title: { type: 'string', default: 'Render in the cloud', group: 'Text', translate: true },
  kicker: { type: 'string', default: 'CHAPTER', group: 'Text', translate: true },
  align: { type: 'string', default: 'left', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
};

export default () => (
  <Group id="root">
    <ChapterCardStage
      id="stage"
      align={align}
      blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
      delay={delay}
      exit={exit}
      hold={hold}
      kicker={kicker}
      number={number}
      opacity={(t) => 0.3 + 0.7 * clamp(focus, 0, 1)}
      scale={(t) => {
        const landed = delay + 1.3;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.5) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.5), 0, 1) : 0;
        const f = clamp(focus, 0, 1);
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        return (1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * f);
      }}
      title={title}
      y={54}
    />
  </Group>
);
