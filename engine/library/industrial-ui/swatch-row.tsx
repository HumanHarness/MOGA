// <swatch-row> (examples/industrial-ui/components/swatch-row): the accent colours as cut-corner chips rising one after
// another, a trace bar under the current one (`active`), each name under its chip. Fills its box (`boxW` × `boxH`)
// from the top left. The converter passes the colours in `colours` and their names in `labels`, and each chip's
// `side` and the `gap` between them as the stage works them out.
// prettier-ignore
export const meta = {"preview":{"duration":2}};
export const params = {
  labels: { type: 'list', default: ['yellow', 'ice', 'amber', 'lime'], group: 'Swatches' },
  colours: { type: 'list', default: ['#FFFA00', '#7DE6FF', '#FFB31F', '#B8FF3D'], group: 'Swatches' },
  active: { type: 'number', default: -1, group: 'Look' },
  showNames: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  side: { type: 'number', default: 140, group: 'Box' },
  gap: { type: 'number', default: 28, group: 'Box' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 640, group: 'Box' },
  boxH: { type: 'number', default: 200, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  trace: { type: 'color', default: '#FFFA00', group: 'Colour' },
};

export default () => (
  <Group
    id="exit"
    opacity={(t) => {
      const k = exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
      const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
      return exit === 'fade' ? 1 - k : 1;
    }}
    x={(t) => {
      const k = exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
      const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
      return -boxW / 2 + left - (exit === 'wipe' ? k * 24 : 0);
    }}
    y={(t) => -boxH / 2 - boxH}
    w={(t) => {
      const k = exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
      const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
      return 2 * boxW - left;
    }}
    h={(t) => 3 * boxH}
    clip
  >
    <Group
      id="box"
      x={(t) => {
        const k =
          exit === 'wipe' || exit === 'fade' ? (duration > 0 ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (duration - 0.45)) / 0.45, 0, 1)) : 0) : 0;
        const left = exit === 'wipe' ? boxW * (k * 1.1 - 0.1) : -boxW;
        return -left;
      }}
      y={(t) => boxH}
    >
      {colours.map((colour, i) => (
        <Group
          id="chip"
          clip
          mask="inverse"
          x={(t) => i * (side + gap)}
          y={(t) => side * (1 - ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * 0.1) / 0.45, 0, 1)))}
          w={(t) => side}
          h={(t) => side * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * 0.1) / 0.45, 0, 1))}
        >
          <Path
            id="chip-corner"
            d="M0,-1V0H-1Z"
            fill="#fff"
            x={(t) => side}
            y={(t) => side * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * 0.1) / 0.45, 0, 1))}
            scale={(t) => side * 0.14 * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * 0.1) / 0.45, 0, 1))}
          />
          <Rect
            id="chip-fill"
            fill={colour}
            x={(t) => side / 2}
            y={(t) => (side * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * 0.1) / 0.45, 0, 1))) / 2}
            w={(t) => side}
            h={(t) => side * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * 0.1) / 0.45, 0, 1))}
          />
        </Group>
      ))}
      {labels.map((name, i) => (
        <Group id="under">
          <Rect
            id="bar"
            when={abs(active - i) < 0.5}
            fill={trace}
            h={4}
            y={(t) => side + 10}
            w={(t) => side * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.5) / 0.3, 0, 1))}
            x={(t) => i * (side + gap) + (side * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.5) / 0.3, 0, 1))) / 2}
          />
          <Text
            id="name"
            when={showNames > 0.5}
            text={name}
            font="IU Saira"
            weight={600}
            stretch={125}
            upper
            letterSpacing={0.14}
            size={(t) => max(20, side * 0.11)}
            lineHeight={1.574}
            color={ink2}
            x={(t) => i * (side + gap) + size('name').w / 2}
            y={(t) => side + 18 + max(20, side * 0.11) * 0.787}
            split="chars"
            glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
            unitGlyph={(t, u, units) => {
              const k = clamp((t - i * 0.1 - 0.2) / 0.36, 0, 1);
              const settled = floor(units * k + 0.000001);
              const shown = -floor(-(units * min(1, k * 1.6)));
              const f = floor(floor(t * rate + 0.000001) / 2);
              return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(5 + i * 7919 + f, u - settled) * 40);
            }}
          />
        </Group>
      ))}
    </Group>
  </Group>
);
