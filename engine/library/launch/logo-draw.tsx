// <logo-draw> (examples/launch/components/logo-draw): a mark drawn the way it was designed: its outline traced by a
// pen, then flooded with colour as the line lets go, settling with a small spring; the name rises out of a mask beside
// it. Holds with a slow push and leaves together. Sizes are at 1080p (the mark 260 px high unless `size`), the mark and
// name centred together where it is placed.
//
// The mark is `d`, path data in its `view` box ("x y width height"), the built-in four-pointed spark in 0 0 100 100
// unless given. It is `size` high and as wide as its view says.
import LogoDrawStage from './logo-draw/stage.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3.5}};

export const params = {
  d: { type: 'string', default: 'M50 6 C56 32 68 44 94 50 C68 56 56 68 50 94 C44 68 32 56 6 50 C32 44 44 32 50 6 Z', group: 'Look' },
  view: { type: 'string', default: '0 0 100 100', group: 'Look' },
  name: { type: 'string', default: 'Lumen', group: 'Text', translate: true },
  size: { type: 'number', default: 0, min: 0, group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
};

export default () => (
  <Group id="root">
    <LogoDrawStage
      id="stage"
      blur={(t) => (1 - clamp(focus, 0, 1)) * 10}
      d={d}
      delay={delay}
      name={name}
      opacity={(t) => {
        const floodAt = delay + 0.88;
        const nameAt = floodAt + 0.15;
        const landed = nameAt + 0.8;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
      }}
      scale={(t) => {
        const floodAt = delay + 0.88;
        const nameAt = floodAt + 0.15;
        const landed = nameAt + 0.8;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        return (1 + 0.02 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1)) * (1 - l * 0.05);
      }}
      size={size}
      view={view}
    />
  </Group>
);
