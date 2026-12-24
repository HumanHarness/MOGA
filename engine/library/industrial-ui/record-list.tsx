// <record-list> (examples/industrial-ui/components/record-list): a counter over a list of records (a number tag, a
// date, a name, a count), stepping in one after another; the current one's tag in the accent and a trace bar at its
// left; totals under them counting up. Anchored at the top left of its box (`boxW` × `boxH`). The converter splits
// the stage's `rows` into `tags`, `dates`, `names` and `counts`, and `totals` into `tlabels`, `tunits` and
// `tfinal` (the value as written), with the first four values as numbers (`tv0`…, `td0`… their decimals); the
// counter is written `counterText` ("{}" after the zeros that pad it to `digits`).
// prettier-ignore
export const meta = {"preview":{"duration":3.5}};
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
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 820, group: 'Box' },
  boxH: { type: 'number', default: 520, group: 'Box' },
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
      <Text
        id="label"
        text={label}
        font="'IU Saira', 'Noto Sans SC'"
        weight={600}
        stretch={125}
        upper
        letterSpacing={0.14}
        size={(t) => max(24 * zoom, 20)}
        lineHeight={1.574}
        color={ink2}
        x={(t) => size('label').w / 2}
        y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) - size('label').h / 2}
        split="chars"
        glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
        unitGlyph={(t, u, units) => {
          const k = clamp(t / 0.36, 0, 1);
          const settled = floor(units * k + 0.000001);
          const shown = -floor(-(units * min(1, k * 1.6)));
          const f = floor(floor(t * rate + 0.000001) / 2);
          return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(3 * 7919 + f, u - settled) * 40);
        }}
      />
      <Text
        id="counter"
        text={counterText}
        value={(t) => floor(from + (to - from) * ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.1) / 1.4, 0, 1)) + 0.5)}
        font="IU Saira"
        weight={800}
        stretch={112}
        tabular
        letterSpacing={0.04}
        size={(t) => 44 * zoom}
        lineHeight={1}
        color={ink}
        x={(t) => boxW - size('counter').w / 2}
        y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) - size('counter').h / 2}
      />
      <Rect
        id="rule"
        fill={ink}
        h={(t) => 2 * zoom}
        y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) + 15 * zoom}
        w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0) / 0.42, 0, 1)) * boxW}
        x={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0) / 0.42, 0, 1)) * boxW) / 2}
      />
      <Group id="lines">
        {tags.map((tag, i) => (
          <Rect
            id="line"
            fill={rule}
            h={1}
            y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) + 16 * zoom + i * 62 * zoom + 62 * zoom - 0.5}
            w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (0.35 + i * pace)) / 0.42, 0, 1)) * boxW}
            x={(t) =>
              (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1))) * -14 * zoom +
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (0.35 + i * pace)) / 0.42, 0, 1)) * boxW) / 2
            }
            opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1)) * 1.5, 0, 1)}
          />
        ))}
      </Group>
      <Group id="bars">
        {tags.map((tag, i) => (
          <Rect
            id="bar"
            fill={trace}
            when={abs(current - i) < 0.5}
            w={(t) => 4 * zoom}
            x={(t) => 2 * zoom + (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1))) * -14 * zoom}
            y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) + 16 * zoom + i * 62 * zoom + 31 * zoom}
            h={(t) => 62 * 0.76 * zoom * ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (0.35 + i * pace) + 0.2) / 0.3, 0, 1))}
            opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1)) * 1.5, 0, 1)}
          />
        ))}
      </Group>
      <Group id="tags">
        {tags.map((tag, i) => (
          <Group
            id="tag"
            clip
            mask="inverse"
            x={(t) => 14 * zoom + (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1))) * -14 * zoom}
            y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) + 16 * zoom + i * 62 * zoom + 18 * zoom}
            w={(t) => 96 * zoom}
            h={(t) => 26 * zoom}
            opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1)) * 1.5, 0, 1)}
          >
            <Path id="tag-corner" d="M0,-1V0H-1Z" fill="#fff" x={(t) => 96 * zoom} y={(t) => 26 * zoom} scale={(t) => 7 * zoom} />
            <Rect
              id="tag-ground"
              fill={tagBg}
              opacity={(t) => (abs(current - i) < 0.5 ? 0 : 1)}
              x={(t) => 48 * zoom}
              y={(t) => 13 * zoom}
              w={(t) => 96 * zoom}
              h={(t) => 26 * zoom}
            />
            <Text
              id="tag-text"
              text={tag}
              font="IU Saira"
              weight={700}
              stretch={112}
              size={(t) => max(20 * zoom, 20)}
              lineHeight={1.574}
              color={tagFg}
              opacity={(t) => (abs(current - i) < 0.5 ? 0 : 1)}
              x={(t) => 8 * zoom + size('tag-text').w / 2}
              y={(t) => 4 * zoom + size('tag-text').h / 2}
            />
            <Rect
              id="tag-ground-on"
              fill={signal}
              opacity={(t) => (abs(current - i) < 0.5 ? 1 : 0)}
              x={(t) => 48 * zoom}
              y={(t) => 13 * zoom}
              w={(t) => 96 * zoom}
              h={(t) => 26 * zoom}
            />
            <Text
              id="tag-text-on"
              text={tag}
              font="IU Saira"
              weight={700}
              stretch={112}
              size={(t) => max(20 * zoom, 20)}
              lineHeight={1.574}
              color={onSignal}
              opacity={(t) => (abs(current - i) < 0.5 ? 1 : 0)}
              x={(t) => 8 * zoom + size('tag-text-on').w / 2}
              y={(t) => 4 * zoom + size('tag-text-on').h / 2}
            />
          </Group>
        ))}
      </Group>
      {dates.map((date, i) => (
        <Text
          id="date"
          text={date}
          font="IU Saira"
          weight={500}
          stretch={112}
          tabular
          size={(t) => max(24 * zoom, 20)}
          lineHeight={1.574}
          color={ink2}
          x={(t) => 144 * zoom + (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1))) * -14 * zoom + size('date').w / 2}
          y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) + 16 * zoom + i * 62 * zoom + 31 * zoom}
          opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1)) * 1.5, 0, 1)}
          split="chars"
          glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
          unitGlyph={(t, u, units) => {
            const k = clamp((t - (0.35 + i * pace)) / 0.36, 0, 1);
            const settled = floor(units * k + 0.000001);
            const shown = -floor(-(units * min(1, k * 1.6)));
            const f = floor(floor(t * rate + 0.000001) / 2);
            return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(40 + i * 7919 + f, u - settled) * 40);
          }}
        />
      ))}
      {counts.map((count, i) => (
        <Text
          id="count"
          text={count}
          font="'IU Saira', 'Noto Sans SC'"
          weight={600}
          tabular
          size={(t) => max(24 * zoom, 20)}
          lineHeight={1.574}
          color={ink2}
          x={(t) => boxW + (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1))) * -14 * zoom - size('count').w / 2}
          y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) + 16 * zoom + i * 62 * zoom + 31 * zoom}
          opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1)) * 1.5, 0, 1)}
        />
      ))}
      {names.map((name, i) => (
        <Group
          id="name"
          clip
          x={(t) => 294 * zoom + (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1))) * -14 * zoom}
          y={(t) => max(44 * zoom, max(24 * zoom, 20) * 1.574) + 16 * zoom + i * 62 * zoom}
          w={(t) => max(0, boxW - 294 * zoom - size('count').w)}
          h={(t) => 62 * zoom}
          opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.35 + i * pace)) / 0.32, 0, 1)) * 1.5, 0, 1)}
        >
          <Text
            id="name-text"
            text={name}
            font="Noto Sans SC"
            weight={700}
            size={(t) => max(28 * zoom, 20)}
            lineHeight={1.448}
            color={ink}
            x={(t) => size('name-text').w / 2}
            y={(t) => 31 * zoom}
          />
        </Group>
      ))}
      {tlabels.map((tlabel, i) => (
        <Text
          id="tlabel"
          text={tlabel}
          font="IU Saira"
          weight={600}
          stretch={125}
          upper
          letterSpacing={0.14}
          size={(t) => max(20 * zoom, 20)}
          lineHeight={1.574}
          color={ink2}
          opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) * 2, 0, 1)}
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
            text={tf}
            font="IU Saira"
            weight={800}
            stretch={112}
            tabular
            size={(t) => 44 * zoom}
            lineHeight={1.1}
            color={ink}
            opacity={(t) => (ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) >= 1 ? 1 : 0)}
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
            text="{}"
            value={(t) =>
              (i === 0 ? tv0 : i === 1 ? tv1 : i === 2 ? tv2 : tv3) *
              ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1))
            }
            digits={0}
            font="IU Saira"
            weight={800}
            stretch={112}
            tabular
            size={(t) => 44 * zoom}
            lineHeight={1.1}
            color={ink}
            opacity={(t) =>
              ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) >= 1 ||
              abs((i === 0 ? td0 : i === 1 ? td1 : i === 2 ? td2 : td3) - 0) > 0.5
                ? 0
                : clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) * 2, 0, 1)
            }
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
            text="{}"
            value={(t) =>
              (i === 0 ? tv0 : i === 1 ? tv1 : i === 2 ? tv2 : tv3) *
              ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1))
            }
            digits={1}
            font="IU Saira"
            weight={800}
            stretch={112}
            tabular
            size={(t) => 44 * zoom}
            lineHeight={1.1}
            color={ink}
            opacity={(t) =>
              ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) >= 1 ||
              abs((i === 0 ? td0 : i === 1 ? td1 : i === 2 ? td2 : td3) - 1) > 0.5
                ? 0
                : clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) * 2, 0, 1)
            }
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
            text="{}"
            value={(t) =>
              (i === 0 ? tv0 : i === 1 ? tv1 : i === 2 ? tv2 : tv3) *
              ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1))
            }
            digits={2}
            font="IU Saira"
            weight={800}
            stretch={112}
            tabular
            size={(t) => 44 * zoom}
            lineHeight={1.1}
            color={ink}
            opacity={(t) =>
              ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) >= 1 ||
              abs((i === 0 ? td0 : i === 1 ? td1 : i === 2 ? td2 : td3) - 2) > 0.5
                ? 0
                : clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) * 2, 0, 1)
            }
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
          text={tunit}
          font="'IU Saira', 'Noto Sans SC'"
          weight={400}
          size={(t) => max(24 * zoom, 20)}
          lineHeight={1.448}
          color={ink2}
          opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.45 + tags.length * pace + i * 0.1)) / 0.6, 0, 1)) * 2, 0, 1)}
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
  </Group>
);
