// <curve-plot> (examples/industrial-ui/components/curve-plot): the pack's motion curves plotted side by side, each
// drawn out from its corner with a dot riding its end, a wide label and a Chinese name under it; then three heavy bars
// stopping hard at the bottom right, the middle one in the accent. Fills its box (`boxW` × `boxH`). The converter
// passes each curve's plot as SVG path data in `paths`, `sz` square, its curve's name in `kinds` (snap, mech or ease,
// which the dot follows), and its words in `labels` and `cns`.
// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
  labels: { type: 'list', default: ['APPEAR', 'IN / OUT', 'COLOUR'], group: 'Text', translate: true },
  cns: { type: 'list', default: ['出现时用', '进入和退出', '颜色变化'], group: 'Text', translate: true },
  kinds: { type: 'list', default: ['snap', 'mech', 'ease'], group: 'Curves' },
  paths: { type: 'list', default: ['M0 0', 'M0 0', 'M0 0'], group: 'Curves' },
  sz: { type: 'number', default: 210.67, group: 'Curves' },
  bars: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  pace: { type: 'number', default: 0.3, min: 0.038, max: 2, group: 'Timing' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 800, group: 'Box' },
  boxH: { type: 'number', default: 460, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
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
      <Group id="axes">
        {labels.map((lab, i) => (
          <Group id="axis" x={(t) => i * (sz + 40 * (boxW / 640))}>
            <Rect
              id="axis-y"
              fill={ink}
              w={(t) => max(1, sz / 180)}
              x={0}
              h={(t) => sz * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * pace) / 0.42, 0, 1))}
              y={(t) => (sz * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * pace) / 0.42, 0, 1))) / 2}
            />
            <Rect
              id="axis-x"
              fill={ink}
              h={(t) => max(1, sz / 180)}
              y={(t) => sz}
              w={(t) => sz * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * pace) / 0.42, 0, 1))}
              x={(t) => (sz * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * pace) / 0.42, 0, 1))) / 2}
            />
            <Ellipse id="end" fill={ink} w={(t) => 6 * (sz / 180)} h={(t) => 6 * (sz / 180)} y={(t) => sz} />
          </Group>
        ))}
      </Group>
      {paths.map((d, i) => (
        <Group
          id="curve"
          clip
          x={(t) => i * (sz + 40 * (boxW / 640)) - 4 * (sz / 180)}
          y={(t) => -sz}
          w={(t) => clamp((t - i * pace - 0.2) / 0.6, 0, 1) * sz + 4 * (sz / 180)}
          h={(t) => 3 * sz}
        >
          <Path id="curve-line" d={d} stroke={ink} strokeWidth={(t) => 2.4 * (sz / 180)} x={(t) => 4 * (sz / 180)} y={(t) => sz} />
        </Group>
      ))}
      {kinds.map((kind, i) => (
        <Ellipse
          id="dot"
          fill={signal}
          stroke={ink}
          strokeWidth={(t) => 1.2 * (sz / 180)}
          w={(t) => 10 * (sz / 180)}
          h={(t) => 10 * (sz / 180)}
          x={(t) => i * (sz + 40 * (boxW / 640)) + clamp((t - i * pace - 0.2) / 0.6, 0, 1) * sz}
          y={(t) =>
            sz -
            (kind === 'mech'
              ? ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * pace - 0.2) / 0.6, 0, 1))
              : kind === 'ease'
                ? ease('cubic-bezier(0.2, 0.7, 0.1, 1)', clamp((t - i * pace - 0.2) / 0.6, 0, 1))
                : ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - i * pace - 0.2) / 0.6, 0, 1))) *
              sz
          }
          opacity={(t) => (clamp((t - i * pace - 0.2) / 0.6, 0, 1) > 0 ? 1 : 0)}
        />
      ))}
      {labels.map((lab, i) => (
        <Text
          id="lab"
          text={lab}
          font="'IU Saira', 'Noto Sans SC'"
          weight={600}
          stretch={125}
          upper
          letterSpacing={0.14}
          size={(t) => max(24 * (sz / 180), 20)}
          lineHeight={1.574}
          color={ink}
          x={(t) => i * (sz + 40 * (boxW / 640)) + size('lab').w / 2}
          y={(t) => sz + 18 * (sz / 180) + max(24 * (sz / 180), 20) * 0.787}
          split="chars"
          glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
          unitGlyph={(t, u, units) => {
            const k = clamp((t - i * pace - 0.3) / 0.36, 0, 1);
            const settled = floor(units * k + 0.000001);
            const shown = -floor(-(units * min(1, k * 1.6)));
            const f = floor(floor(t * rate + 0.000001) / 2);
            return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(9 + i * 7919 + f, u - settled) * 40);
          }}
        />
      ))}
      {cns.map((cn, i) => (
        <Text
          id="cn"
          text={cn}
          font="Noto Sans SC"
          weight={400}
          size={(t) => max(24 * (sz / 180), 20)}
          lineHeight={1.448}
          color={ink2}
          x={(t) => i * (sz + 40 * (boxW / 640)) + size('cn').w / 2}
          y={(t) => sz + 18 * (sz / 180) + max(24 * (sz / 180), 20) * 1.574 + max(24 * (sz / 180), 20) * 0.724}
          opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - i * pace + 0.4) / 0.3, 0, 1))}
        />
      ))}
      <Rect
        id="bar-0"
        when={bars > 0.5}
        fill={ink}
        h={(t) => 16 * (sz / 180)}
        y={(t) => boxH - (2 * 30 + 8) * (sz / 180)}
        w={(t) => 64 * (sz / 180) * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - labels.length * pace + 0.4 + 0) / 0.36, 0, 1))}
        x={(t) => boxW - (64 * (sz / 180) * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - labels.length * pace + 0.4 + 0) / 0.36, 0, 1))) / 2}
      />
      <Rect
        id="bar-1"
        when={bars > 0.5}
        fill={signal}
        h={(t) => 16 * (sz / 180)}
        y={(t) => boxH - (1 * 30 + 8) * (sz / 180)}
        w={(t) => 64 * (sz / 180) * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - labels.length * pace + 0.4 + 0.1) / 0.36, 0, 1))}
        x={(t) => boxW - (64 * (sz / 180) * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - labels.length * pace + 0.4 + 0.1) / 0.36, 0, 1))) / 2}
      />
      <Rect
        id="bar-2"
        when={bars > 0.5}
        fill={ink}
        h={(t) => 16 * (sz / 180)}
        y={(t) => boxH - (0 * 30 + 8) * (sz / 180)}
        w={(t) => 64 * (sz / 180) * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - labels.length * pace + 0.4 + 0.2) / 0.36, 0, 1))}
        x={(t) => boxW - (64 * (sz / 180) * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - labels.length * pace + 0.4 + 0.2) / 0.36, 0, 1))) / 2}
      />
    </Group>
  </Group>
);
