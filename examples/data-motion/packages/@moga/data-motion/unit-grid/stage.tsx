import UnitGridBody from './body.tsx';

export const params = {
  amount: { type: 'number', default: 73, min: 0, group: 'Data' },
  total: { type: 'number', default: 100, min: 1, max: 400, group: 'Data' },
  columns: { type: 'number', default: 10, min: 1, group: 'Look' },
  shape: { type: 'string', default: 'square', group: 'Look' },
  suffix: { type: 'string', default: '%', group: 'Text' },
  label: { type: 'string', default: 'of renders finish under a minute', group: 'Text', translate: true },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
  width: { type: 'number', default: 1600, min: 1, group: 'Box' },
  height: { type: 'number', default: 900, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <UnitGridBody
      id="body"
      amount={amount}
      columns={columns}
      delay={delay}
      exit={exit}
      height={height}
      hold={hold}
      label={label}
      opacity={(t) => {
        const filled = clamp(floor(amount + 0.5), 0, max(1, min(400, floor(total + 0.5))));
        const spread = min(1.4, 0.4 + filled * 0.012);
        const landed = delay + 0.55 + spread + 0.5;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
      }}
      shape={shape}
      suffix={suffix}
      total={total}
      width={width}
      y={(t) => {
        const filled = clamp(floor(amount + 0.5), 0, max(1, min(400, floor(total + 0.5))));
        const spread = min(1.4, 0.4 + filled * 0.012);
        const landed = delay + 0.55 + spread + 0.5;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return l * 40 * max(0.25, min(width / 1600, height / 900)) - height * 0.05;
      }}
    />
  </Group>
);
