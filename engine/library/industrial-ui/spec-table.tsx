// <spec-table> (examples/industrial-ui/components/spec-table): numbered rows divided by hairlines, the way a manual
// lists specifications: an ink index tag, then the row's cells (a wide English label, a bold Chinese name, values or a
// note) stepping in one after another; the current row's tag in the accent (`active`, keyable). Anchored at the top
// left of its box (`boxW` × `boxH`). The converter splits the stage's `rows` into `head` (a first row starting with
// #) and the cells a row at a time, each in the list its kind draws (`cn`, `en` or `v`; "" in the others), with
// a tag for each row in `tags`, and lays the columns out across the box (`x0`… their left edges, `w0`… widths).
// prettier-ignore
export const meta = {"preview":{"duration":2.5}};
export const params = {
  head: { type: 'list', default: [], group: 'Text', translate: true },
  cn: { type: 'list', default: ['', '网页', '', '', '手机网页', '', '', 'iOS', '', '', '', ''], group: 'Text', translate: true },
  en: { type: 'list', default: ['WEB', '', '', 'MOBILE WEB', '', '', 'IOS', '', '', 'ANDROID', '', ''], group: 'Text', translate: true },
  v: { type: 'list', default: ['', '', '样式表直接引用', '', '', 'H5 与 PWA', '', '', 'SwiftUI 写法', '', 'Android', 'Compose 写法'], group: 'Text' },
  tags: { type: 'list', default: ['01', '02', '03', '04'], group: 'Text' },
  active: { type: 'number', default: -1, group: 'Look' },
  numbered: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  pace: { type: 'number', default: 0.1, min: 0.038, max: 2, group: 'Timing' },
  rowHeight: { type: 'number', default: 64, min: 24, max: 200, group: 'Look' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  ncols: { type: 'number', default: 3, min: 1, max: 6, group: 'Columns' },
  x0: { type: 'number', default: 88, group: 'Columns' },
  x1: { type: 'number', default: 341, group: 'Columns' },
  x2: { type: 'number', default: 594, group: 'Columns' },
  x3: { type: 'number', default: 0, group: 'Columns' },
  x4: { type: 'number', default: 0, group: 'Columns' },
  x5: { type: 'number', default: 0, group: 'Columns' },
  w0: { type: 'number', default: 229, group: 'Columns' },
  w1: { type: 'number', default: 229, group: 'Columns' },
  w2: { type: 'number', default: 506, group: 'Columns' },
  w3: { type: 'number', default: 0, group: 'Columns' },
  w4: { type: 'number', default: 0, group: 'Columns' },
  w5: { type: 'number', default: 0, group: 'Columns' },
  boxW: { type: 'number', default: 1100, group: 'Box' },
  boxH: { type: 'number', default: 420, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  rule: { type: 'color', default: 'light-dark(#D6D6D0, #333333)', group: 'Colour' },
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
      <Rect
        id="head-line"
        when={head.length > 0}
        fill={ink}
        h={(t) => 2 * zoom}
        y={(t) => 43 * zoom}
        w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0) / 0.42, 0, 1)) * boxW}
        x={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0) / 0.42, 0, 1)) * boxW) / 2}
        opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0) / 0.32, 0, 1)) * 1.6, 0, 1)}
      />
      {tags.map((tag, i) => (
        <Rect
          id="line"
          fill={rule}
          h={1}
          y={(t) => (head.length > 0 ? 44 * zoom : 0) + i * (rowHeight * zoom) + rowHeight * zoom - 0.5}
          w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (0.1 + i * pace)) / 0.42, 0, 1)) * boxW}
          x={(t) =>
            (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.1 + i * pace)) / 0.32, 0, 1))) * -12 * zoom +
            (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (0.1 + i * pace)) / 0.42, 0, 1)) * boxW) / 2
          }
          opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.1 + i * pace)) / 0.32, 0, 1)) * 1.6, 0, 1)}
        />
      ))}
      <Group id="tags">
        {tags.map((tag, i) => (
          <Group
            id="tag"
            when={numbered > 0.5}
            clip
            mask="inverse"
            x={(t) => 12 * zoom + (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.1 + i * pace)) / 0.32, 0, 1))) * -12 * zoom}
            y={(t) => (head.length > 0 ? 44 * zoom : 0) + i * (rowHeight * zoom) + (rowHeight * zoom - 24 * zoom) / 2}
            w={(t) => 40 * zoom}
            h={(t) => 24 * zoom}
            opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.1 + i * pace)) / 0.32, 0, 1)) * 1.6, 0, 1)}
          >
            <Path id="tag-corner" d="M0,-1V0H-1Z" fill="#fff" x={(t) => 40 * zoom} y={(t) => 24 * zoom} scale={(t) => 7 * zoom} />
            <Rect id="tag-ground" fill={tagBg} x={(t) => 20 * zoom} y={(t) => 12 * zoom} w={(t) => 40 * zoom} h={(t) => 24 * zoom} />
            <Rect
              id="tag-on"
              fill={signal}
              opacity={(t) => (abs(active - i) < 0.5 ? 1 : 0)}
              x={(t) => 20 * zoom}
              y={(t) => 12 * zoom}
              w={(t) => 40 * zoom}
              h={(t) => 24 * zoom}
            />
            <Text
              id="tag-text"
              text={tag}
              font="IU Saira"
              weight={700}
              stretch={112}
              tabular
              size={(t) => max(20 * zoom, 20)}
              lineHeight={1.574}
              color={tagFg}
              opacity={(t) => (abs(active - i) < 0.5 ? 0 : 1)}
              x={(t) => 20 * zoom}
              y={(t) => 12 * zoom}
            />
            <Text
              id="tag-text-on"
              text={tag}
              font="IU Saira"
              weight={700}
              stretch={112}
              tabular
              size={(t) => max(20 * zoom, 20)}
              lineHeight={1.574}
              color={onSignal}
              opacity={(t) => (abs(active - i) < 0.5 ? 1 : 0)}
              x={(t) => 20 * zoom}
              y={(t) => 12 * zoom}
            />
          </Group>
        ))}
      </Group>
      {head.map((cell, i) => (
        <Group
          id="head"
          clip
          x={(t) =>
            (i === 0 ? x0 : i === 1 ? x1 : i === 2 ? x2 : i === 3 ? x3 : i === 4 ? x4 : x5) +
            (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0) / 0.32, 0, 1))) * -12 * zoom
          }
          y={0}
          w={(t) => (i === 0 ? w0 : i === 1 ? w1 : i === 2 ? w2 : i === 3 ? w3 : i === 4 ? w4 : w5)}
          h={(t) => 44 * zoom}
          opacity={(t) => (i < ncols ? clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0) / 0.32, 0, 1)) * 1.6, 0, 1) : 0)}
        >
          <Text
            id="head-text"
            text={cell}
            font="IU Saira"
            weight={600}
            stretch={125}
            letterSpacing={0.14}
            color={ink2}
            size={(t) => max(24 * zoom, 20)}
            lineHeight={1.574}
            x={(t) => size('head-text').w / 2}
            y={(t) => (44 * zoom) / 2}
            split="chars"
            glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
            unitGlyph={(t, u, units) => {
              const k = clamp((t - (0 + 0.05 + i * 0.038)) / 0.36, 0, 1);
              const settled = floor(units * k + 0.000001);
              const shown = -floor(-(units * min(1, k * 1.6)));
              const f = floor(floor(t * rate + 0.000001) / 2);
              return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(31 + i * 7919 + f, u - settled) * 40);
            }}
          />
        </Group>
      ))}
      {en.map((cell, i) => (
        <Group
          id="en"
          clip
          x={(t) =>
            (i % ncols === 0 ? x0 : i % ncols === 1 ? x1 : i % ncols === 2 ? x2 : i % ncols === 3 ? x3 : i % ncols === 4 ? x4 : x5) +
            (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.1 + floor(i / ncols) * pace)) / 0.32, 0, 1))) * -12 * zoom
          }
          y={(t) => (head.length > 0 ? 44 * zoom : 0) + floor(i / ncols) * (rowHeight * zoom)}
          w={(t) => (i % ncols === 0 ? w0 : i % ncols === 1 ? w1 : i % ncols === 2 ? w2 : i % ncols === 3 ? w3 : i % ncols === 4 ? w4 : w5)}
          h={(t) => rowHeight * zoom}
          opacity={(t) =>
            i % ncols < ncols ? clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.1 + floor(i / ncols) * pace)) / 0.32, 0, 1)) * 1.6, 0, 1) : 0
          }
        >
          <Text
            id="en-text"
            text={cell}
            font="IU Saira"
            weight={700}
            stretch={125}
            letterSpacing={0.1}
            upper
            color={ink}
            size={(t) => max(24 * zoom, 20)}
            lineHeight={1.574}
            x={(t) => size('en-text').w / 2}
            y={(t) => (rowHeight * zoom) / 2}
            split="chars"
            glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
            unitGlyph={(t, u, units) => {
              const k = clamp((t - (0.1 + floor(i / ncols) * pace + 0.05 + (i % ncols) * 0.038)) / 0.36, 0, 1);
              const settled = floor(units * k + 0.000001);
              const shown = -floor(-(units * min(1, k * 1.6)));
              const f = floor(floor(t * rate + 0.000001) / 2);
              return k >= 1 || u < settled
                ? -1
                : u >= shown
                  ? -2
                  : floor(seeded(31 + (floor(i / ncols) + (head.length > 0 ? 1 : 0)) * 7 + (i % ncols) * 7919 + f, u - settled) * 40);
            }}
          />
        </Group>
      ))}
      {v.map((cell, i) => (
        <Group
          id="v"
          clip
          x={(t) =>
            (i % ncols === 0 ? x0 : i % ncols === 1 ? x1 : i % ncols === 2 ? x2 : i % ncols === 3 ? x3 : i % ncols === 4 ? x4 : x5) +
            (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.1 + floor(i / ncols) * pace)) / 0.32, 0, 1))) * -12 * zoom
          }
          y={(t) => (head.length > 0 ? 44 * zoom : 0) + floor(i / ncols) * (rowHeight * zoom)}
          w={(t) => (i % ncols === 0 ? w0 : i % ncols === 1 ? w1 : i % ncols === 2 ? w2 : i % ncols === 3 ? w3 : i % ncols === 4 ? w4 : w5)}
          h={(t) => rowHeight * zoom}
          opacity={(t) =>
            i % ncols < ncols ? clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.1 + floor(i / ncols) * pace)) / 0.32, 0, 1)) * 1.6, 0, 1) : 0
          }
        >
          <Text
            id="v-text"
            text={cell}
            font="IU Saira"
            weight={500}
            color={ink2}
            size={(t) => max(24 * zoom, 20)}
            lineHeight={1.574}
            x={(t) => size('v-text').w / 2}
            y={(t) => (rowHeight * zoom) / 2}
            split="chars"
            glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
            unitGlyph={(t, u, units) => {
              const k = clamp((t - (0.1 + floor(i / ncols) * pace + 0.05 + (i % ncols) * 0.038)) / 0.36, 0, 1);
              const settled = floor(units * k + 0.000001);
              const shown = -floor(-(units * min(1, k * 1.6)));
              const f = floor(floor(t * rate + 0.000001) / 2);
              return k >= 1 || u < settled
                ? -1
                : u >= shown
                  ? -2
                  : floor(seeded(31 + (floor(i / ncols) + (head.length > 0 ? 1 : 0)) * 7 + (i % ncols) * 7919 + f, u - settled) * 40);
            }}
          />
        </Group>
      ))}
      {cn.map((cell, i) => (
        <Group
          id="cn"
          clip
          x={(t) =>
            (i % ncols === 0 ? x0 : i % ncols === 1 ? x1 : i % ncols === 2 ? x2 : i % ncols === 3 ? x3 : i % ncols === 4 ? x4 : x5) +
            (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.1 + floor(i / ncols) * pace)) / 0.32, 0, 1))) * -12 * zoom
          }
          y={(t) => (head.length > 0 ? 44 * zoom : 0) + floor(i / ncols) * (rowHeight * zoom)}
          w={(t) => (i % ncols === 0 ? w0 : i % ncols === 1 ? w1 : i % ncols === 2 ? w2 : i % ncols === 3 ? w3 : i % ncols === 4 ? w4 : w5)}
          h={(t) => rowHeight * zoom}
          opacity={(t) =>
            i % ncols < ncols ? clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.1 + floor(i / ncols) * pace)) / 0.32, 0, 1)) * 1.6, 0, 1) : 0
          }
        >
          <Text
            id="cn-text"
            text={cell}
            font="Noto Sans SC"
            weight={800}
            color={ink}
            size={(t) => 32 * zoom}
            lineHeight={1.448}
            x={(t) => size('cn-text').w / 2}
            y={(t) => (rowHeight * zoom) / 2}
          />
        </Group>
      ))}
    </Group>
  </Group>
);
