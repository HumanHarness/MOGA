// <ring-stat> (examples/data-motion/components/ring-stat): a ring that fills to a share while the number in its middle
// counts with it, and its label under it. Keyframe `amount` to move it from one share to another after it lands (the
// ring and the number follow), and `focus` to push it back. It fills a `width` × `height` box centred where it is
// placed (the stage's element box), its type scaled with the box (designed at 640 wide).
//
// The stage calls the share `value` and the start `start`: here they are `amount` and `delay` (`renamed` in
// engine/convert.ts). Each expression repeats the timeline: the track springs open `delay` seconds in, the arc sweeps
// and the number counts 0.5 s later over 1.5 s, the label fades up 0.4 s after the number; it holds 1.5 s at least (or
// `hold` seconds) and leaves so it is gone at the element's end.
import RingStatStage from './ring-stat/stage.tsx';

// prettier-ignore
export const meta = {"preview":{"duration":3.5}};

export const params = {
  amount: { type: 'number', default: 72, min: 0, group: 'Data' },
  total: { type: 'number', default: 100, min: 0, group: 'Data' },
  suffix: { type: 'string', default: '%', group: 'Text' },
  label: { type: 'string', default: 'of teams ship weekly', group: 'Text', translate: true },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
  width: { type: 'number', default: 640, min: 1, group: 'Box' },
  height: { type: 'number', default: 760, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <RingStatStage
      id="stage"
      amount={amount}
      blur={(t) => (1 - clamp(focus, 0, 1)) * 10 * max(0.25, min(width, height) / 640)}
      delay={delay}
      exit={exit}
      focus={focus}
      height={height}
      hold={hold}
      label={label}
      scale={(t) => {
        const s0 = delay + 0.2;
        const landed = s0 + 1.8;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        const drift = clamp((t - landed) / max(1, out - landed + 1), 0, 1);
        return (1 + 0.015 * (0.5 - cos(PI * drift) / 2)) * (0.94 + 0.06 * clamp(focus, 0, 1));
      }}
      suffix={suffix}
      total={total}
      width={width}
      y={height * 0.05}
    />
  </Group>
);
