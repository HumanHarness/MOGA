export const params = {
  labels: { type: 'list', default: ['APPEAR', 'IN / OUT', 'COLOUR'], group: 'Text', translate: true },
  cns: { type: 'list', default: ['出现时用', '进入和退出', '颜色变化'], group: 'Text', translate: true },
  kinds: { type: 'list', default: ['snap', 'mech', 'ease'], group: 'Curves' },
  paths: { type: 'list', default: ['M0 0', 'M0 0', 'M0 0'], group: 'Curves' },
  sz: { type: 'number', default: 210.67, group: 'Curves' },
  bars: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  pace: { type: 'number', default: 0.3, min: 0.038, max: 2, group: 'Timing' },
  boxW: { type: 'number', default: 800, group: 'Box' },
  boxH: { type: 'number', default: 460, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Group id="axes">
      {labels.map((lab, i) => (
        <Layer id="axis" x={(t) => i * (sz + 40 * (boxW / 640))}>
          <Rect
            id="axis-y"
            fill={ink}
            h={(t) => sz * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * pace) / 0.42, 0, 1))}
            w={(t) => max(1, sz / 180)}
            x={0}
            y={(t) => (sz * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * pace) / 0.42, 0, 1))) / 2}
          />
          <Rect
            id="axis-x"
            fill={ink}
            h={(t) => max(1, sz / 180)}
            w={(t) => sz * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * pace) / 0.42, 0, 1))}
            x={(t) => (sz * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * pace) / 0.42, 0, 1))) / 2}
            y={(t) => sz}
          />
          <Ellipse id="end" fill={ink} h={(t) => 6 * (sz / 180)} w={(t) => 6 * (sz / 180)} y={(t) => sz} />
          <Draw id="draw" in={[ref('axis-y'), ref('axis-x'), ref('end')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
      ))}
    </Group>
    {paths.map((d, i) => (
      <Layer
        id="curve"
        clip={true}
        h={(t) => 3 * sz}
        w={(t) => clamp((t - i * pace - 0.2) / 0.6, 0, 1) * sz + 4 * (sz / 180)}
        x={(t) => i * (sz + 40 * (boxW / 640)) - 4 * (sz / 180)}
        y={(t) => -sz}
      >
        <Path id="curve-line" d={d} stroke={ink} strokeWidth={(t) => 2.4 * (sz / 180)} x={(t) => 4 * (sz / 180)} y={(t) => sz} />
        <Draw id="draw" in={[ref('curve-line')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
    ))}
    {kinds.map((kind, i) => (
      <Ellipse
        id="dot"
        fill={signal}
        h={(t) => 10 * (sz / 180)}
        opacity={(t) => (clamp((t - i * pace - 0.2) / 0.6, 0, 1) > 0 ? 1 : 0)}
        stroke={ink}
        strokeWidth={(t) => 1.2 * (sz / 180)}
        w={(t) => 10 * (sz / 180)}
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
      />
    ))}
    {labels.map((lab, i) => (
      <Text
        id="lab"
        color={ink}
        font="'IU Saira', 'Noto Sans SC'"
        glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
        letterSpacing={0.14}
        lineHeight={1.574}
        size={(t) => max(24 * (sz / 180), 20)}
        split="chars"
        stretch={125}
        text={lab}
        unitGlyph={(t, u, units) => {
          const k = clamp((t - i * pace - 0.3) / 0.36, 0, 1);
          const settled = floor(units * k + 0.000001);
          const shown = -floor(-(units * min(1, k * 1.6)));
          const f = floor(floor(t * rate + 0.000001) / 2);
          return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(9 + i * 7919 + f, u - settled) * 40);
        }}
        upper={true}
        weight={600}
        x={(t) => i * (sz + 40 * (boxW / 640)) + size('lab').w / 2}
        y={(t) => sz + 18 * (sz / 180) + max(24 * (sz / 180), 20) * 0.787}
      />
    ))}
    {cns.map((cn, i) => (
      <Text
        id="cn"
        color={ink2}
        font="Noto Sans SC"
        lineHeight={1.448}
        opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - i * pace + 0.4) / 0.3, 0, 1))}
        size={(t) => max(24 * (sz / 180), 20)}
        text={cn}
        weight={400}
        x={(t) => i * (sz + 40 * (boxW / 640)) + size('cn').w / 2}
        y={(t) => sz + 18 * (sz / 180) + max(24 * (sz / 180), 20) * 1.574 + max(24 * (sz / 180), 20) * 0.724}
      />
    ))}
    <Rect
      id="bar-0"
      fill={ink}
      h={(t) => 16 * (sz / 180)}
      w={(t) => 64 * (sz / 180) * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - labels.length * pace + 0.4 + 0) / 0.36, 0, 1))}
      when={bars > 0.5}
      x={(t) => boxW - (64 * (sz / 180) * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - labels.length * pace + 0.4 + 0) / 0.36, 0, 1))) / 2}
      y={(t) => boxH - (2 * 30 + 8) * (sz / 180)}
    />
    <Rect
      id="bar-1"
      fill={signal}
      h={(t) => 16 * (sz / 180)}
      w={(t) => 64 * (sz / 180) * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - labels.length * pace + 0.4 + 0.1) / 0.36, 0, 1))}
      when={bars > 0.5}
      x={(t) => boxW - (64 * (sz / 180) * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - labels.length * pace + 0.4 + 0.1) / 0.36, 0, 1))) / 2}
      y={(t) => boxH - (1 * 30 + 8) * (sz / 180)}
    />
    <Rect
      id="bar-2"
      fill={ink}
      h={(t) => 16 * (sz / 180)}
      w={(t) => 64 * (sz / 180) * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - labels.length * pace + 0.4 + 0.2) / 0.36, 0, 1))}
      when={bars > 0.5}
      x={(t) => boxW - (64 * (sz / 180) * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - labels.length * pace + 0.4 + 0.2) / 0.36, 0, 1))) / 2}
      y={(t) => boxH - (0 * 30 + 8) * (sz / 180)}
    />
  </Group>
);
