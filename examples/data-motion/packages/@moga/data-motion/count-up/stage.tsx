import CountUpCard from './card.tsx';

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
  width: { type: 'number', default: 1200, min: 1, group: 'Box' },
  height: { type: 'number', default: 600, min: 1, group: 'Box' },
};

export default () => (
  <Group id="root">
    <CountUpCard
      id="card"
      delay={delay}
      height={height}
      label={label}
      look={look}
      opacity={(t) => clamp(ease('out(2)', t - delay, 0.45), 0, 1)}
      places={places}
      prefix={prefix}
      roll={roll}
      scale={(t) => 0.88 + 0.12 * max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 0))}
      suffix={suffix}
      target={target}
      width={width}
      y={(t) => {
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
        return (
          l * 40 * (look === 'tile' ? max(0.25, min(width / 640, height / 560)) : max(0.25, min(width / 1200, height / 600))) -
          height * 0.05 +
          (1 - max(0, ease('{md.sys.motion.spring.expressive.spatial.fast}', t - delay, 0))) *
            60 *
            (look === 'tile' ? max(0.25, min(width / 640, height / 560)) : max(0.25, min(width / 1200, height / 600)))
        );
      }}
    />
  </Group>
);
