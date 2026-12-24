// <count-up> (examples/data-motion/components/count-up): one big number that lands on its value. `roll` spins each
// digit like a slot reel, the columns settling left to right with a little motion blur while they spin; off, it counts
// on a long decelerating curve. `look: tile` sets it on a card with a bar that fills with it; `plain` sets it on the
// frame. A prefix ($) and a suffix (%, k, +) sit beside it, the label under it. Keyframe `focus` to push it back. It
// fills a `width` × `height` box centred where it is placed (the stage's element box), its type scaled with the box
// (designed at 1200 × 600 plain, 640 × 560 as a tile).
//
// The number is a row of slots, right-aligned as the stage's are: seven integer digits with their thousands commas, a
// point and two decimals, each shown while the number has it (so up to 9,999,999.99). A reel shows the digit standing
// and the one coming, and slides between them. The number shrinks to fit its box by scaling the row as laid out.
// The stage's `start` is `delay` here (`renamed` in engine/convert.ts). Each expression repeats the timeline: the
// card springs in `delay` seconds in, the count runs from 0.4 s over 1.5 s (the reels 0.18 s more a column), the label
// fades up 0.45 s in; it holds 1.5 s at least (or `hold` seconds) and leaves so it is gone at the element's end.
import CountUpStage from './count-up/stage.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":4}};

export const params = {
  target: { type: 'number', default: 12480, group: 'Data' },
  places: { type: 'number', default: -1, min: -1, max: 2, group: 'Data' },
  prefix: { type: 'string', default: '', group: 'Text' },
  suffix: { type: 'string', default: '+', group: 'Text' },
  label: { type: 'string', default: 'videos rendered this week', group: 'Text', translate: true },
  look: { type: 'string', default: 'plain', group: 'Look' },
  roll: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
  width: { type: 'number', default: 1200, min: 1, group: 'Box' },
  height: { type: 'number', default: 600, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <CountUpStage
      id="stage"
      blur={(t) => (1 - clamp(focus, 0, 1)) * 10 * (look === 'tile' ? max(0.25, min(width / 640, height / 560)) : max(0.25, min(width / 1200, height / 600)))}
      delay={delay}
      exit={exit}
      height={height}
      hold={hold}
      label={label}
      look={look}
      opacity={(t) => {
        const a = abs(target);
        const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
        const pl = places >= 0 ? floor(places + 0.5) : dec;
        const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
        const n =
          1 + (fin >= 10 ? 1 : 0) + (fin >= 100 ? 1 : 0) + (fin >= 1000 ? 1 : 0) + (fin >= 10000 ? 1 : 0) + (fin >= 100000 ? 1 : 0) + (fin >= 1000000 ? 1 : 0);
        const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
        const s0 = delay + 0.15;
        const landed = s0 + 1.75 + (roll > 0 ? 0.18 * chars : 0);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
      }}
      places={places}
      prefix={prefix}
      roll={roll}
      scale={(t) => {
        const a = abs(target);
        const dec = abs(a * 10 - floor(a * 10 + 0.5)) < 0.000001 ? (abs(a - floor(a + 0.5)) < 0.000001 ? 0 : 1) : 2;
        const pl = places >= 0 ? floor(places + 0.5) : dec;
        const fin = floor(a * pow(10, pl) + 0.5) / pow(10, pl);
        const n =
          1 + (fin >= 10 ? 1 : 0) + (fin >= 100 ? 1 : 0) + (fin >= 1000 ? 1 : 0) + (fin >= 10000 ? 1 : 0) + (fin >= 100000 ? 1 : 0) + (fin >= 1000000 ? 1 : 0);
        const chars = n + (n > 3 ? 1 : 0) + (n > 6 ? 1 : 0) + (pl > 0 ? pl + 1 : 0);
        const s0 = delay + 0.15;
        const landed = s0 + 1.75 + (roll > 0 ? 0.18 * chars : 0);
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        return (1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1));
      }}
      suffix={suffix}
      target={target}
      width={width}
      y={height * 0.05}
    />
  </Group>
);
