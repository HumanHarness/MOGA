import HubSpokesRing from './ring.tsx';

export const params = {
  center: { type: 'string', default: 'MOGA', group: 'Text', translate: true },
  items: { type: 'list', default: ['Figma', 'Slack', 'Notion', 'GitHub', 'Linear', 'Drive'], group: 'Text', translate: true },
  delay: { type: 'number', default: 0.2, min: 0, group: 'Timing' },
  every: { type: 'number', default: 0.18, min: 0.08, group: 'Timing' },
  hold: { type: 'number', default: 0, min: 0, group: 'Timing' },
  exit: { type: 'number', default: 1, min: 0, max: 1, group: 'Timing' },
  focus: { type: 'number', default: 1, group: 'Look' },
};

export default () => (
  <Group id="root">
    <HubSpokesRing
      id="ring"
      center={center}
      delay={delay}
      every={every}
      exit={exit}
      hold={hold}
      items={items}
      opacity={(t) => {
        const each = max(0.08, every);
        const landed = delay + 0.4 + each * max(0, items.length - 1) + 0.45 + 0.4;
        const out = hold > 0 ? landed + hold : duration > 0 ? max(landed + 1.5, duration - 0.4) : landed + 2.5;
        const l = exit > 0 && t > out ? clamp(ease('in(3)', t - out, 0.4), 0, 1) : 0;
        return (0.3 + 0.7 * clamp(focus, 0, 1)) * (1 - l);
      }}
      y={-54}
    />
  </Group>
);
