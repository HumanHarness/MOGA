import SwatchRowChip from './chip.tsx';

export const params = {
  labels: { type: 'list', default: ['yellow', 'ice', 'amber', 'lime'], group: 'Swatches' },
  colours: { type: 'list', default: ['#FFFA00', '#7DE6FF', '#FFB31F', '#B8FF3D'], group: 'Swatches' },
  active: { type: 'number', default: -1, group: 'Look' },
  showNames: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  side: { type: 'number', default: 140, group: 'Box' },
  gap: { type: 'number', default: 28, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  trace: { type: 'color', default: '#FFFA00', group: 'Colour' },
};

export default () => (
  <Group id="root">
    {colours.map((colour, i) => (
      <SwatchRowChip
        id="chip"
        clip={true}
        colour={colour}
        h={(t) => side * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * 0.1) / 0.45, 0, 1))}
        index={i}
        side={side}
        w={(t) => side}
        x={(t) => i * (side + gap)}
        y={(t) => side * (1 - ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * 0.1) / 0.45, 0, 1)))}
      />
    ))}
    {labels.map((name, i) => (
      <Group id="under">
        <Rect
          id="bar"
          fill={trace}
          h={4}
          w={(t) => side * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.5) / 0.3, 0, 1))}
          when={abs(active - i) < 0.5}
          x={(t) => i * (side + gap) + (side * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.5) / 0.3, 0, 1))) / 2}
          y={(t) => side + 10}
        />
        <Text
          id="name"
          color={ink2}
          font="IU Saira"
          glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
          letterSpacing={0.14}
          lineHeight={1.574}
          size={(t) => max(20, side * 0.11)}
          split="chars"
          stretch={125}
          text={name}
          unitGlyph={(t, u, units) => {
            const k = clamp((t - i * 0.1 - 0.2) / 0.36, 0, 1);
            const settled = floor(units * k + 0.000001);
            const shown = -floor(-(units * min(1, k * 1.6)));
            const f = floor(floor(t * rate + 0.000001) / 2);
            return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(5 + i * 7919 + f, u - settled) * 40);
          }}
          upper={true}
          weight={600}
          when={showNames > 0.5}
          x={(t) => i * (side + gap) + size('name').w / 2}
          y={(t) => side + 18 + max(20, side * 0.11) * 0.787}
        />
      </Group>
    ))}
  </Group>
);
