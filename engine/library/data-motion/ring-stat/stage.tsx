import RingStatBody from './body.tsx';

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
    <RingStatBody
      id="body"
      amount={amount}
      delay={delay}
      exit={exit}
      height={height}
      hold={hold}
      label={label}
      opacity={(t) => {
        const s0 = delay + 0.2;
        const landed = s0 + 1.8;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
      }}
      suffix={suffix}
      total={total}
      width={width}
      y={(t) => {
        const s0 = delay + 0.2;
        const landed = s0 + 1.8;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return l * 40 * max(0.25, min(width, height) / 640) - height * 0.05;
      }}
    />
  </Group>
);
