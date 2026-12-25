// <countdown-flip> (examples/launch/components/countdown-flip): 3, 2, 1 on a split-flap card: each second the top half
// of the number folds down over the next, with a ring round the card draining as the second runs out; on zero the word
// ("Live") pops out of the card on a spring and the ring bursts outward. Holds with a slow push and leaves together.
// Sizes are at 1080p (the card's number 300 px), centred where it is placed.
//
// Each expression repeats the countdown's timeline: second i starts `delay` + i × `each` in, its flip takes the first
// 40 % of it (at most 0.32 s): the old top folds down (0 → -90°), then the new bottom unfolds (90° → 0).
import CountdownFlipStage from './countdown-flip/stage.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":5}};

export const params = {
  from: { type: 'number', default: 3, min: 1, max: 99, group: 'Text' },
  word: { type: 'string', default: 'Live', group: 'Text', translate: true },
  each: { type: 'number', default: 1, min: 0.4, group: 'Timing' },
  delay: { type: 'number', default: 0.4, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Group id="root">
    <CountdownFlipStage
      id="stage"
      blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
      delay={delay}
      each={each}
      from={from}
      opacity={(t) => {
        const zeroAt = delay + max(1, min(99, floor(from + 0.5))) * max(0.4, each);
        const landed = zeroAt + 0.6;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
      }}
      scale={(t) => {
        const zeroAt = delay + max(1, min(99, floor(from + 0.5))) * max(0.4, each);
        const landed = zeroAt + 0.6;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        return (1 + 0.02 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1)) * (1 - l * 0.05);
      }}
      word={word}
    />
  </Group>
);
