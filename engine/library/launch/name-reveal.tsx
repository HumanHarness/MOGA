// <name-reveal> (examples/launch/components/name-reveal): a product's name landing like an airport board: every letter
// spins through a reel of other letters and stops on its own, left to right, each a beat after the last; a rule draws
// under it and the tagline rises. The reels are the stage's (the same hash), the same every render. Holds with a slow
// push and leaves together. The name is 240 px at 1080p, smaller when it would pass 80 %% of the width (measured whole
// by an unseen copy, `measure`).
//
// A reel is two texts laid out alike, each unit inside its own line's box (unitMask): one shows the glyph the reel is
// on and slides up out of the box, the other the next glyph sliding in under it; at rest the first shows the letter.
// A reel spins capitals and digits (the stage spins small letters for a small letter). Spaces are not units here, so
// a letter's place (which its beat and reel read) is its unit's spread across the whole name: exact at both ends.
import NameRevealStage from './name-reveal/stage.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3.5}};

export const params = {
  name: { type: 'string', default: 'LUMEN', group: 'Text', translate: true },
  tagline: { type: 'string', default: 'Light for every screen', group: 'Text', translate: true },
  spin: { type: 'number', default: 8, min: 2, max: 30, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Group id="root">
    <NameRevealStage
      id="stage"
      blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
      delay={delay}
      exit={exit}
      hold={hold}
      name={name}
      opacity={(t) => {
        const px = 240 * min(1, 1536 / max(1, size('stage/measure').w));
        const N = len(name);
        const n = max(2, floor(spin + 0.5));
        const each = min(0.09, 0.9 / max(1, N - 1));
        const last = delay + (N - 1) * each + 0.7 + n * 0.03;
        const landed = last + 0.7;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
      }}
      scale={(t) => {
        const px = 240 * min(1, 1536 / max(1, size('stage/measure').w));
        const N = len(name);
        const n = max(2, floor(spin + 0.5));
        const each = min(0.09, 0.9 / max(1, N - 1));
        const last = delay + (N - 1) * each + 0.7 + n * 0.03;
        const landed = last + 0.7;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        return (1 + 0.02 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1)) * (1 - l * 0.05);
      }}
      spin={spin}
      tagline={tagline}
    />
  </Group>
);
