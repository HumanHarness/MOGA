import RecordListTag from './tag.tsx';

export const params = {
  label: { type: 'string', default: '// RECORDS 记录', group: 'Text', translate: true },
  from: { type: 'number', default: 2600, group: 'Counter' },
  to: { type: 'number', default: 2780, group: 'Counter' },
  counterText: { type: 'string', default: '00{}', group: 'Counter' },
  tags: { type: 'list', default: ['No.024', 'No.023', 'No.022', 'No.021'], group: 'Text' },
  dates: { type: 'list', default: ['2026.10.17', '2026.10.10', '2026.10.08', '2026.09.29'], group: 'Text' },
  names: { type: 'list', default: ['仓储节点的布线记录', '第二阶段的设备清单', '夜班巡检路线的调整', '写给新成员的工具说明'], group: 'Text', translate: true },
  counts: { type: 'list', default: ['6,380 字', '9,102 字', '4,577 字', '3,214 字'], group: 'Text' },
  current: { type: 'number', default: 0, group: 'Look' },
  tlabels: { type: 'list', default: ['RECORDS', 'WORDS', 'DAYS', 'DONE'], group: 'Totals', translate: true },
  tunits: { type: 'list', default: ['篇', '字', '天', '%'], group: 'Totals', translate: true },
  tfinal: { type: 'list', default: ['24', '48,210', '214', '63'], group: 'Totals' },
  tv0: { type: 'number', default: 24, group: 'Totals' },
  tv1: { type: 'number', default: 48210, group: 'Totals' },
  tv2: { type: 'number', default: 214, group: 'Totals' },
  tv3: { type: 'number', default: 63, group: 'Totals' },
  td0: { type: 'number', default: 0, group: 'Totals' },
  td1: { type: 'number', default: 0, group: 'Totals' },
  td2: { type: 'number', default: 0, group: 'Totals' },
  td3: { type: 'number', default: 0, group: 'Totals' },
  pace: { type: 'number', default: 0.38, min: 0.038, max: 2, group: 'Timing' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  boxW: { type: 'number', default: 820, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  rule: { type: 'color', default: 'light-dark(#D6D6D0, #333333)', group: 'Colour' },
  trace: { type: 'color', default: '#FFFA00', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
  tagBg: { type: 'color', default: 'light-dark(#161616, #3A3A3A)', group: 'Colour' },
  tagFg: { type: 'color', default: 'light-dark(#FFFFFF, #EDEDED)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Text
      id="label"
      color={ink2}
      font="'IU Saira', 'Noto Sans SC'"
      glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
      letterSpacing={0.14}
      lineHeight={1.574}
      size={(t) => max(24 * zoom, 20)}
      split="chars"
      stretch={125}
      text={label}
      unitGlyph={(t, u, units) => {
        const k = clamp(t / 0.36, 0, 1);
        const settled = floor(units * k + 0.000001);
        const shown = -floor(-(units * min(1, k * 1.6)));
        const f = floor(floor(t * rate + 0.000001) / 2);
        return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(3 * 7919 + f, u - settled) * 40);
      }}
      upper={true}
      weight={600}
      x={(t) => size('label').w / 2}
      y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) - size('label').h / 2}
    />
    <Text
      id="counter"
      color={ink}
      font="IU Saira"
      letterSpacing={0.04}
      lineHeight={1}
      size={(t) => 44 * zoom}
      stretch={112}
      tabular={true}
      text={counterText}
      value={(t) => floor(from + (to - from) * ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.1) / 1.4, 0, 1)) + 0.5)}
      weight={800}
      x={(t) => boxW - size('counter').w / 2}
      y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) - size('counter').h / 2}
    />
    <Rect
      id="rule"
      fill={ink}
      h={(t) => 2 * zoom}
      w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0) / 0.42, 0, 1)) * boxW}
      x={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0) / 0.42, 0, 1)) * boxW) / 2}
      y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) + 15 * zoom}
    />
    <Group id="lines">
      {tags.map((tag, i) => (
        <Rect
          id="line"
          fill={rule}
          h={1}
          opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1)) * 1.5, 0, 1)}
          w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (0.35 + i * pace)) / 0.42, 0, 1)) * boxW}
          x={(t) =>
            (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1))) * -14 * zoom +
            (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (0.35 + i * pace)) / 0.42, 0, 1)) * boxW) / 2
          }
          y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) + 16 * zoom + i * 62 * zoom + 62 * zoom - 0.5}
        />
      ))}
    </Group>
    <Group id="bars">
      {tags.map((tag, i) => (
        <Rect
          id="bar"
          fill={trace}
          h={(t) => 62 * 0.76 * zoom * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (0.35 + i * pace) + 0.2) / 0.3, 0, 1))}
          opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1)) * 1.5, 0, 1)}
          w={(t) => 4 * zoom}
          when={abs(current - i) < 0.5}
          x={(t) => 2 * zoom + (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1))) * -14 * zoom}
          y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) + 16 * zoom + i * 62 * zoom + 31 * zoom}
        />
      ))}
    </Group>
    <Group id="tags">
      {tags.map((tag, i) => (
        <RecordListTag
          id="tag"
          clip={true}
          current={current}
          h={(t) => 26 * zoom}
          index={i}
          onSignal={onSignal}
          opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1)) * 1.5, 0, 1)}
          signal={signal}
          tag={tag}
          tagBg={tagBg}
          tagFg={tagFg}
          w={(t) => 96 * zoom}
          x={(t) => 14 * zoom + (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1))) * -14 * zoom}
          y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) + 16 * zoom + i * 62 * zoom + 18 * zoom}
          zoom={zoom}
        />
      ))}
    </Group>
    {dates.map((date, i) => (
      <Text
        id="date"
        color={ink2}
        font="IU Saira"
        glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
        lineHeight={1.574}
        opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1)) * 1.5, 0, 1)}
        size={(t) => max(24 * zoom, 20)}
        split="chars"
        stretch={112}
        tabular={true}
        text={date}
        unitGlyph={(t, u, units) => {
          const k = clamp((t - (0.35 + i * pace)) / 0.36, 0, 1);
          const settled = floor(units * k + 0.000001);
          const shown = -floor(-(units * min(1, k * 1.6)));
          const f = floor(floor(t * rate + 0.000001) / 2);
          return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(40 + i * 7919 + f, u - settled) * 40);
        }}
        weight={500}
        x={(t) => 144 * zoom + (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1))) * -14 * zoom + size('date').w / 2}
        y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) + 16 * zoom + i * 62 * zoom + 31 * zoom}
      />
    ))}
    {counts.map((count, i) => (
      <Text
        id="count"
        color={ink2}
        font="'IU Saira', 'Noto Sans SC'"
        lineHeight={1.574}
        opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1)) * 1.5, 0, 1)}
        size={(t) => max(24 * zoom, 20)}
        tabular={true}
        text={count}
        weight={600}
        x={(t) => boxW + (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1))) * -14 * zoom - size('count').w / 2}
        y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) + 16 * zoom + i * 62 * zoom + 31 * zoom}
      />
    ))}
    {names.map((name, i) => (
      <Layer
        id="name"
        clip={true}
        h={(t) => 62 * zoom}
        opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1)) * 1.5, 0, 1)}
        w={(t) => max(0, boxW - 294 * zoom - size('count').w)}
        x={(t) => 294 * zoom + (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1))) * -14 * zoom}
        y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) + 16 * zoom + i * 62 * zoom}
      >
        <Text
          id="name-text"
          color={ink}
          font="Noto Sans SC"
          lineHeight={1.448}
          size={(t) => max(28 * zoom, 20)}
          text={name}
          weight={700}
          x={(t) => size('name-text').w / 2}
          y={(t) => 31 * zoom}
        />
        <Draw id="draw" in={[ref('name-text')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
    ))}
    {tlabels.map((tlabel, i) => (
      <Text
        id="tlabel"
        color={ink2}
        font="IU Saira"
        letterSpacing={0.14}
        lineHeight={1.574}
        opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) * 2, 0, 1)}
        size={(t) => max(20 * zoom, 20)}
        stretch={125}
        text={tlabel}
        upper={true}
        weight={600}
        x={(t) => i * ((boxW - 24 * zoom * (tlabels.length - 1)) / max(1, tlabels.length) + 24 * zoom) + size('tlabel').w / 2}
        y={(t) =>
          max(44 * zoom, max(24 * zoom, 20) * 1.574) +
          16 * zoom +
          tags.length * 62 * zoom +
          (tags.length > 0 ? 34 : 18) * zoom +
          (max(20 * zoom, 20) * 1.574) / 2
        }
      />
    ))}
    <Group id="tvalue-finals">
      {tfinal.map((tf, i) => (
        <Text
          id="tvalue-final"
          color={ink}
          font="IU Saira"
          lineHeight={1.1}
          opacity={(t) => (ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) >= 1 ? 1 : 0)}
          size={(t) => 44 * zoom}
          stretch={112}
          tabular={true}
          text={tf}
          weight={800}
          x={(t) => i * ((boxW - 24 * zoom * (tlabels.length - 1)) / max(1, tlabels.length) + 24 * zoom) + size('tvalue-final').w / 2}
          y={(t) =>
            max(44 * zoom, max(24 * zoom, 20) * 1.574) +
            16 * zoom +
            tags.length * 62 * zoom +
            (tags.length > 0 ? 34 : 18) * zoom +
            max(20 * zoom, 20) * 1.574 +
            6 * zoom +
            44 * zoom * 0.55
          }
        />
      ))}
    </Group>
    <Group id="tvalue0s">
      {tfinal.map((tf, i) => (
        <Text
          id="tvalue0"
          color={ink}
          digits={0}
          font="IU Saira"
          lineHeight={1.1}
          opacity={(t) =>
            ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) >= 1 ||
            abs((i === 0 ? td0 : i === 1 ? td1 : i === 2 ? td2 : td3) - 0) > 0.5
              ? 0
              : clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) * 2, 0, 1)
          }
          size={(t) => 44 * zoom}
          stretch={112}
          tabular={true}
          text="{}"
          value={(t) =>
            (i === 0 ? tv0 : i === 1 ? tv1 : i === 2 ? tv2 : tv3) *
            ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1))
          }
          weight={800}
          x={(t) => i * ((boxW - 24 * zoom * (tlabels.length - 1)) / max(1, tlabels.length) + 24 * zoom) + size('tvalue0').w / 2}
          y={(t) =>
            max(44 * zoom, max(24 * zoom, 20) * 1.574) +
            16 * zoom +
            tags.length * 62 * zoom +
            (tags.length > 0 ? 34 : 18) * zoom +
            max(20 * zoom, 20) * 1.574 +
            6 * zoom +
            44 * zoom * 0.55
          }
        />
      ))}
    </Group>
    <Group id="tvalue1s">
      {tfinal.map((tf, i) => (
        <Text
          id="tvalue1"
          color={ink}
          digits={1}
          font="IU Saira"
          lineHeight={1.1}
          opacity={(t) =>
            ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) >= 1 ||
            abs((i === 0 ? td0 : i === 1 ? td1 : i === 2 ? td2 : td3) - 1) > 0.5
              ? 0
              : clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) * 2, 0, 1)
          }
          size={(t) => 44 * zoom}
          stretch={112}
          tabular={true}
          text="{}"
          value={(t) =>
            (i === 0 ? tv0 : i === 1 ? tv1 : i === 2 ? tv2 : tv3) *
            ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1))
          }
          weight={800}
          x={(t) => i * ((boxW - 24 * zoom * (tlabels.length - 1)) / max(1, tlabels.length) + 24 * zoom) + size('tvalue1').w / 2}
          y={(t) =>
            max(44 * zoom, max(24 * zoom, 20) * 1.574) +
            16 * zoom +
            tags.length * 62 * zoom +
            (tags.length > 0 ? 34 : 18) * zoom +
            max(20 * zoom, 20) * 1.574 +
            6 * zoom +
            44 * zoom * 0.55
          }
        />
      ))}
    </Group>
    <Group id="tvalue2s">
      {tfinal.map((tf, i) => (
        <Text
          id="tvalue2"
          color={ink}
          digits={2}
          font="IU Saira"
          lineHeight={1.1}
          opacity={(t) =>
            ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) >= 1 ||
            abs((i === 0 ? td0 : i === 1 ? td1 : i === 2 ? td2 : td3) - 2) > 0.5
              ? 0
              : clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) * 2, 0, 1)
          }
          size={(t) => 44 * zoom}
          stretch={112}
          tabular={true}
          text="{}"
          value={(t) =>
            (i === 0 ? tv0 : i === 1 ? tv1 : i === 2 ? tv2 : tv3) *
            ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1))
          }
          weight={800}
          x={(t) => i * ((boxW - 24 * zoom * (tlabels.length - 1)) / max(1, tlabels.length) + 24 * zoom) + size('tvalue2').w / 2}
          y={(t) =>
            max(44 * zoom, max(24 * zoom, 20) * 1.574) +
            16 * zoom +
            tags.length * 62 * zoom +
            (tags.length > 0 ? 34 : 18) * zoom +
            max(20 * zoom, 20) * 1.574 +
            6 * zoom +
            44 * zoom * 0.55
          }
        />
      ))}
    </Group>
    {tunits.map((tunit, i) => (
      <Text
        id="tunit"
        color={ink2}
        font="'IU Saira', 'Noto Sans SC'"
        lineHeight={1.448}
        opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) * 2, 0, 1)}
        size={(t) => max(24 * zoom, 20)}
        text={tunit}
        weight={400}
        x={(t) => i * ((boxW - 24 * zoom * (tlabels.length - 1)) / max(1, tlabels.length) + 24 * zoom) + size('tunit').w / 2}
        y={(t) =>
          max(44 * zoom, max(24 * zoom, 20) * 1.574) +
          16 * zoom +
          tags.length * 62 * zoom +
          (tags.length > 0 ? 34 : 18) * zoom +
          max(20 * zoom, 20) * 1.574 +
          6 * zoom +
          44 * zoom * 1.1 +
          max(24 * zoom, 20) * 0.724
        }
      />
    ))}
  </Group>
);
