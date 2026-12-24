// <lower-third> (examples/motion/components/lower-third): who is speaking, at the bottom left (or right) of the
// title-safe area, on a plate that keeps it legible over any footage. The accent bar grows first, the plate wipes open
// from it, the name rises out of its mask a beat later and the role after it. It holds long enough to read both twice,
// then leaves in reverse, faster than it came: the words drop away, the plate wipes shut into the bar, the bar shrinks
// right behind it. Sizes are at 1080p (1em = 1px), in a 1920 × 1080 box centred where it is placed.
//
// Each expression repeats the strap's timeline: the name `delay` + 0.22 s in, the role 0.14 s later; it holds to read
// both twice (or `hold` seconds), then leaves so it is gone at the element's end.
import LowerThirdStrap from './lower-third/strap.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":7.5}};

export const params = {
  name: { type: 'string', default: 'Ada Lovelace', group: 'Text', translate: true },
  role: { type: 'string', default: 'Analyst, Analytical Engine', group: 'Text', translate: true },
  side: { type: 'string', default: 'left', group: 'Look' },
  accent: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
};

export default () => (
  <Group id="root">
    <LowerThirdStrap
      id="strap"
      accent={accent}
      delay={delay}
      exit={exit}
      hold={hold}
      name={name}
      opacity={(t) => 0.35 + 0.65 * clamp(focus, 0, 1)}
      role={role}
      scale={(t) => 0.94 + 0.06 * clamp(focus, 0, 1)}
      side={side}
      x={side === 'right' ? 844.8 : -844.8}
      y={410.4}
    />
  </Group>
);
