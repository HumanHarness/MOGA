// <ledger-table> (examples/industrial-ui/components/ledger-table): a figure label and a title over a heavy rule, then a
// table ruled in hairlines that draw out row by row, then column by column, its words decoding into each cell from the
// top left: the first row names the columns (`heads`), the first column the rows; figures in the wide face (`figs`),
// words in bold Chinese (`words`; each "" where the other draws). Anchored at the top left of its box (`boxW` wide).
// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
  fig: { type: 'string', default: 'FIG. 01-5 · 示意', group: 'Text', translate: true },
  title: { type: 'string', default: '// LEDGER', group: 'Text', translate: true },
  heads: { type: 'list', default: ['项目', '读数', '状态'], group: 'Text', translate: true },
  words: { type: 'list', default: ['数据库', '', '正常', '磁盘', '', ''], group: 'Text', translate: true },
  figs: { type: 'list', default: ['', '2.6 MB', '', '', '15.7 GB', '1.5 GB'], group: 'Text' },
  ncols: { type: 'number', default: 3, min: 1, group: 'Text' },
  rowHeight: { type: 'number', default: 120, min: 24, group: 'Look' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 860, group: 'Box' },
  boxH: { type: 'number', default: 520, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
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
        id="fig"
        text={fig}
        font="'IU Saira', 'Noto Sans SC'"
        weight={600}
        stretch={125}
        upper
        letterSpacing={0.14}
        size={(t) => max(24 * zoom, 20)}
        lineHeight={1.574}
        color={ink2}
        x={(t) => size('fig').w / 2}
        y={(t) => max(24 * zoom, 20) * (cjk(fig) ? 0.812 : 0.787)}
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
        id="title"
        text={title}
        font="'IU Saira', 'Noto Sans SC'"
        weight={600}
        stretch={125}
        upper
        letterSpacing={0.14}
        size={(t) => max(24 * zoom, 20)}
        lineHeight={1.574}
        color={ink}
        x={(t) => size('title').w / 2}
        y={(t) => (empty(fig) ? 0 : max(24 * zoom, 20) * (cjk(fig) ? 1.599 : 1.574)) + 24 * zoom + max(24 * zoom, 20) * (cjk(title) ? 0.812 : 0.787)}
        split="chars"
        glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
        unitGlyph={(t, u, units) => {
          const k = clamp((t - 0.08) / 0.36, 0, 1);
          const settled = floor(units * k + 0.000001);
          const shown = -floor(-(units * min(1, k * 1.6)));
          const f = floor(floor(t * rate + 0.000001) / 2);
          return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(5 * 7919 + f, u - settled) * 40);
        }}
      />
      <Rect
        id="heavy"
        fill={ink}
        h={(t) => 2 * zoom}
        y={(t) =>
          (empty(fig) ? 0 : max(24 * zoom, 20) * (cjk(fig) ? 1.599 : 1.574)) + 24 * zoom + max(24 * zoom, 20) * (cjk(title) ? 1.599 : 1.574) + 14 * zoom + zoom
        }
        w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.1) / 0.42, 0, 1)) * boxW}
        x={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.1) / 0.42, 0, 1)) * boxW) / 2}
      />
      <Group id="tops" opacity={0.75}>
        {words.map((w, i) => (
          <Rect
            id="top"
            fill={ink}
            h={1}
            y={(t) =>
              (empty(fig) ? 0 : max(24 * zoom, 20) * (cjk(fig) ? 1.599 : 1.574)) +
              24 * zoom +
              max(24 * zoom, 20) * (cjk(title) ? 1.599 : 1.574) +
              14 * zoom +
              42 * zoom +
              (max(24 * zoom, 20) * 1.15 + 14 * zoom) +
              (floor(i / max(1, ncols)) + 1 - 1) * rowHeight * zoom +
              0.5
            }
            w={(t) =>
              ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.2 + (floor(i / max(1, ncols)) + 1) * 0.06) / 0.42, 0, 1)) *
              (i % max(1, ncols) === 0 ? 0.8 : 1) *
              (boxW / (max(1, ncols) - 0.2))
            }
            x={(t) =>
              (i % max(1, ncols) === 0 ? 0 : ((i % max(1, ncols)) - 0.2) * (boxW / (max(1, ncols) - 0.2))) +
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.2 + (floor(i / max(1, ncols)) + 1) * 0.06) / 0.42, 0, 1)) *
                (i % max(1, ncols) === 0 ? 0.8 : 1) *
                (boxW / (max(1, ncols) - 0.2))) /
                2
            }
          />
        ))}
      </Group>
      <Group id="lefts" opacity={0.75}>
        {words.map((w, i) => (
          <Rect
            id="left"
            when={i % max(1, ncols) > 0}
            fill={ink}
            w={1}
            x={(t) => (i % max(1, ncols) === 0 ? 0 : ((i % max(1, ncols)) - 0.2) * (boxW / (max(1, ncols) - 0.2))) + 0.5}
            h={(t) =>
              ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.36 + (i % max(1, ncols)) * 0.06 + (floor(i / max(1, ncols)) + 1) * 0.03) / 0.36, 0, 1)) *
              rowHeight *
              zoom
            }
            y={(t) =>
              (empty(fig) ? 0 : max(24 * zoom, 20) * (cjk(fig) ? 1.599 : 1.574)) +
              24 * zoom +
              max(24 * zoom, 20) * (cjk(title) ? 1.599 : 1.574) +
              14 * zoom +
              42 * zoom +
              (max(24 * zoom, 20) * 1.15 + 14 * zoom) +
              (floor(i / max(1, ncols)) + 1 - 1) * rowHeight * zoom +
              (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.36 + (i % max(1, ncols)) * 0.06 + (floor(i / max(1, ncols)) + 1) * 0.03) / 0.36, 0, 1)) *
                rowHeight *
                zoom) /
                2
            }
          />
        ))}
      </Group>
      <Rect
        id="bottom"
        fill={ink}
        opacity={0.75}
        h={1}
        y={(t) =>
          (empty(fig) ? 0 : max(24 * zoom, 20) * (cjk(fig) ? 1.599 : 1.574)) +
          24 * zoom +
          max(24 * zoom, 20) * (cjk(title) ? 1.599 : 1.574) +
          14 * zoom +
          42 * zoom +
          (max(24 * zoom, 20) * 1.15 + 14 * zoom) +
          floor(words.length / max(1, ncols) + 0.5) * rowHeight * zoom +
          0.5
        }
        w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.2 + (floor(words.length / max(1, ncols) + 0.5) + 1) * 0.06) / 0.42, 0, 1)) * boxW}
        x={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.2 + (floor(words.length / max(1, ncols) + 0.5) + 1) * 0.06) / 0.42, 0, 1)) * boxW) / 2}
      />
      {heads.map((v, i) => (
        <Group
          id="head"
          clip
          x={(t) => (i === 0 ? 0 : (i - 0.2) * (boxW / (max(1, ncols) - 0.2)))}
          y={(t) =>
            (empty(fig) ? 0 : max(24 * zoom, 20) * (cjk(fig) ? 1.599 : 1.574)) +
            24 * zoom +
            max(24 * zoom, 20) * (cjk(title) ? 1.599 : 1.574) +
            14 * zoom +
            42 * zoom
          }
          w={(t) => (i === 0 ? 0.8 : 1) * (boxW / (max(1, ncols) - 0.2))}
          h={(t) => max(24 * zoom, 20) * 1.15 + 14 * zoom}
        >
          <Text
            id="head-text"
            text={v}
            font="'Noto Sans SC', 'IU Saira'"
            weight={700}
            color={ink2}
            size={(t) => max(24 * zoom, 20)}
            lineHeight={1.15}
            x={(t) => (i === 0 ? 0 : 22 * zoom) + size('head-text').w / 2}
            y={(t) => (0 === 0 ? 0 : 18 * zoom) + max(24 * zoom, 20) * 0.575}
            split="chars"
            glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
            unitGlyph={(t, u, units) => {
              const k = clamp((t - (0.6 + 0 * 0.1 + (i % max(1, ncols)) * 0.045)) / 0.36, 0, 1);
              const settled = floor(units * k + 0.000001);
              const shown = -floor(-(units * min(1, k * 1.6)));
              const f = floor(floor(t * rate + 0.000001) / 2);
              return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(50 + i * 7919 + f, u - settled) * 40);
            }}
          />
        </Group>
      ))}
      {words.map((v, i) => (
        <Group
          id="word"
          clip
          x={(t) => (i % max(1, ncols) === 0 ? 0 : ((i % max(1, ncols)) - 0.2) * (boxW / (max(1, ncols) - 0.2)))}
          y={(t) =>
            (empty(fig) ? 0 : max(24 * zoom, 20) * (cjk(fig) ? 1.599 : 1.574)) +
            24 * zoom +
            max(24 * zoom, 20) * (cjk(title) ? 1.599 : 1.574) +
            14 * zoom +
            42 * zoom +
            (max(24 * zoom, 20) * 1.15 + 14 * zoom) +
            (floor(i / max(1, ncols)) + 1 - 1) * rowHeight * zoom
          }
          w={(t) => (i % max(1, ncols) === 0 ? 0.8 : 1) * (boxW / (max(1, ncols) - 0.2))}
          h={(t) => rowHeight * zoom}
        >
          <Text
            id="word-text"
            text={v}
            font="'Noto Sans SC', 'IU Saira'"
            weight={800}
            color={ink}
            size={(t) => 32 * zoom}
            lineHeight={1.15}
            x={(t) => (i % max(1, ncols) === 0 ? 0 : 22 * zoom) + size('word-text').w / 2}
            y={(t) => (floor(i / max(1, ncols)) + 1 === 0 ? 0 : 18 * zoom) + 32 * zoom * 0.575}
            split="chars"
            glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
            unitGlyph={(t, u, units) => {
              const k = clamp((t - (0.6 + (floor(i / max(1, ncols)) + 1) * 0.1 + (i % max(1, ncols)) * 0.045)) / 0.36, 0, 1);
              const settled = floor(units * k + 0.000001);
              const shown = -floor(-(units * min(1, k * 1.6)));
              const f = floor(floor(t * rate + 0.000001) / 2);
              return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(50 + (i + max(1, ncols)) * 7919 + f, u - settled) * 40);
            }}
          />
        </Group>
      ))}
      {figs.map((v, i) => (
        <Group
          id="figure"
          clip
          x={(t) => (i % max(1, ncols) === 0 ? 0 : ((i % max(1, ncols)) - 0.2) * (boxW / (max(1, ncols) - 0.2)))}
          y={(t) =>
            (empty(fig) ? 0 : max(24 * zoom, 20) * (cjk(fig) ? 1.599 : 1.574)) +
            24 * zoom +
            max(24 * zoom, 20) * (cjk(title) ? 1.599 : 1.574) +
            14 * zoom +
            42 * zoom +
            (max(24 * zoom, 20) * 1.15 + 14 * zoom) +
            (floor(i / max(1, ncols)) + 1 - 1) * rowHeight * zoom
          }
          w={(t) => (i % max(1, ncols) === 0 ? 0.8 : 1) * (boxW / (max(1, ncols) - 0.2))}
          h={(t) => rowHeight * zoom}
        >
          <Text
            id="figure-text"
            text={v}
            font="IU Saira"
            weight={700}
            stretch={112}
            tabular
            color={ink}
            size={(t) => 44 * zoom}
            lineHeight={1.15}
            x={(t) => (i % max(1, ncols) === 0 ? 0 : 22 * zoom) + size('figure-text').w / 2}
            y={(t) => (floor(i / max(1, ncols)) + 1 === 0 ? 0 : 18 * zoom) + 44 * zoom * 0.575}
            split="chars"
            glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
            unitGlyph={(t, u, units) => {
              const k = clamp((t - (0.6 + (floor(i / max(1, ncols)) + 1) * 0.1 + (i % max(1, ncols)) * 0.045)) / 0.36, 0, 1);
              const settled = floor(units * k + 0.000001);
              const shown = -floor(-(units * min(1, k * 1.6)));
              const f = floor(floor(t * rate + 0.000001) / 2);
              return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(50 + (i + max(1, ncols)) * 7919 + f, u - settled) * 40);
            }}
          />
        </Group>
      ))}
    </Group>
  </Group>
);
