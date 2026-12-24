import LedgerTableTops from './tops.tsx';
import LedgerTableLefts from './lefts.tsx';

export const params = {
  fig: { type: 'string', default: 'FIG. 01-5 · 示意', group: 'Text', translate: true },
  title: { type: 'string', default: '// LEDGER', group: 'Text', translate: true },
  heads: { type: 'list', default: ['项目', '读数', '状态'], group: 'Text', translate: true },
  words: { type: 'list', default: ['数据库', '', '正常', '磁盘', '', ''], group: 'Text', translate: true },
  figs: { type: 'list', default: ['', '2.6 MB', '', '', '15.7 GB', '1.5 GB'], group: 'Text' },
  ncols: { type: 'number', default: 3, min: 1, group: 'Text' },
  rowHeight: { type: 'number', default: 120, min: 24, group: 'Look' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  boxW: { type: 'number', default: 860, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Text
      id="fig"
      color={ink2}
      font="'IU Saira', 'Noto Sans SC'"
      glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
      letterSpacing={0.14}
      lineHeight={1.574}
      size={(t) => max(24 * zoom, 20)}
      split="chars"
      stretch={125}
      text={fig}
      unitGlyph={(t, u, units) => {
        const k = clamp(t / 0.36, 0, 1);
        const settled = floor(units * k + 0.000001);
        const shown = -floor(-(units * min(1, k * 1.6)));
        const f = floor(floor(t * rate + 0.000001) / 2);
        return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(3 * 7919 + f, u - settled) * 40);
      }}
      upper={true}
      weight={600}
      x={(t) => size('fig').w / 2}
      y={(t) => max(24 * zoom, 20) * (cjk(fig) ? 0.812 : 0.787)}
    />
    <Text
      id="title"
      color={ink}
      font="'IU Saira', 'Noto Sans SC'"
      glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
      letterSpacing={0.14}
      lineHeight={1.574}
      size={(t) => max(24 * zoom, 20)}
      split="chars"
      stretch={125}
      text={title}
      unitGlyph={(t, u, units) => {
        const k = clamp((t - 0.08) / 0.36, 0, 1);
        const settled = floor(units * k + 0.000001);
        const shown = -floor(-(units * min(1, k * 1.6)));
        const f = floor(floor(t * rate + 0.000001) / 2);
        return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(5 * 7919 + f, u - settled) * 40);
      }}
      upper={true}
      weight={600}
      x={(t) => size('title').w / 2}
      y={(t) => (empty(fig) ? 0 : max(24 * zoom, 20) * (cjk(fig) ? 1.599 : 1.574)) + 24 * zoom + max(24 * zoom, 20) * (cjk(title) ? 0.812 : 0.787)}
    />
    <Rect
      id="heavy"
      fill={ink}
      h={(t) => 2 * zoom}
      w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.1) / 0.42, 0, 1)) * boxW}
      x={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.1) / 0.42, 0, 1)) * boxW) / 2}
      y={(t) =>
        (empty(fig) ? 0 : max(24 * zoom, 20) * (cjk(fig) ? 1.599 : 1.574)) + 24 * zoom + max(24 * zoom, 20) * (cjk(title) ? 1.599 : 1.574) + 14 * zoom + zoom
      }
    />
    <LedgerTableTops id="tops" boxW={boxW} fig={fig} ink={ink} ncols={ncols} opacity={0.75} rowHeight={rowHeight} title={title} words={words} zoom={zoom} />
    <LedgerTableLefts id="lefts" boxW={boxW} fig={fig} ink={ink} ncols={ncols} opacity={0.75} rowHeight={rowHeight} title={title} words={words} zoom={zoom} />
    <Rect
      id="bottom"
      fill={ink}
      h={1}
      opacity={0.75}
      w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.2 + (floor(words.length / max(1, ncols) + 0.5) + 1) * 0.06) / 0.42, 0, 1)) * boxW}
      x={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.2 + (floor(words.length / max(1, ncols) + 0.5) + 1) * 0.06) / 0.42, 0, 1)) * boxW) / 2}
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
    />
    {heads.map((v, i) => (
      <Layer
        id="head"
        clip={true}
        h={(t) => max(24 * zoom, 20) * 1.15 + 14 * zoom}
        w={(t) => (i === 0 ? 0.8 : 1) * (boxW / (max(1, ncols) - 0.2))}
        x={(t) => (i === 0 ? 0 : (i - 0.2) * (boxW / (max(1, ncols) - 0.2)))}
        y={(t) =>
          (empty(fig) ? 0 : max(24 * zoom, 20) * (cjk(fig) ? 1.599 : 1.574)) +
          24 * zoom +
          max(24 * zoom, 20) * (cjk(title) ? 1.599 : 1.574) +
          14 * zoom +
          42 * zoom
        }
      >
        <Text
          id="head-text"
          color={ink2}
          font="'Noto Sans SC', 'IU Saira'"
          glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
          lineHeight={1.15}
          size={(t) => max(24 * zoom, 20)}
          split="chars"
          text={v}
          unitGlyph={(t, u, units) => {
            const k = clamp((t - (0.6 + 0 * 0.1 + (i % max(1, ncols)) * 0.045)) / 0.36, 0, 1);
            const settled = floor(units * k + 0.000001);
            const shown = -floor(-(units * min(1, k * 1.6)));
            const f = floor(floor(t * rate + 0.000001) / 2);
            return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(50 + i * 7919 + f, u - settled) * 40);
          }}
          weight={700}
          x={(t) => (i === 0 ? 0 : 22 * zoom) + size('head-text').w / 2}
          y={(t) => (0 === 0 ? 0 : 18 * zoom) + max(24 * zoom, 20) * 0.575}
        />
        <Draw id="draw" in={[ref('head-text')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
    ))}
    {words.map((v, i) => (
      <Layer
        id="word"
        clip={true}
        h={(t) => rowHeight * zoom}
        w={(t) => (i % max(1, ncols) === 0 ? 0.8 : 1) * (boxW / (max(1, ncols) - 0.2))}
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
      >
        <Text
          id="word-text"
          color={ink}
          font="'Noto Sans SC', 'IU Saira'"
          glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
          lineHeight={1.15}
          size={(t) => 32 * zoom}
          split="chars"
          text={v}
          unitGlyph={(t, u, units) => {
            const k = clamp((t - (0.6 + (floor(i / max(1, ncols)) + 1) * 0.1 + (i % max(1, ncols)) * 0.045)) / 0.36, 0, 1);
            const settled = floor(units * k + 0.000001);
            const shown = -floor(-(units * min(1, k * 1.6)));
            const f = floor(floor(t * rate + 0.000001) / 2);
            return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(50 + (i + max(1, ncols)) * 7919 + f, u - settled) * 40);
          }}
          weight={800}
          x={(t) => (i % max(1, ncols) === 0 ? 0 : 22 * zoom) + size('word-text').w / 2}
          y={(t) => (floor(i / max(1, ncols)) + 1 === 0 ? 0 : 18 * zoom) + 32 * zoom * 0.575}
        />
        <Draw id="draw" in={[ref('word-text')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
    ))}
    {figs.map((v, i) => (
      <Layer
        id="figure"
        clip={true}
        h={(t) => rowHeight * zoom}
        w={(t) => (i % max(1, ncols) === 0 ? 0.8 : 1) * (boxW / (max(1, ncols) - 0.2))}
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
      >
        <Text
          id="figure-text"
          color={ink}
          font="IU Saira"
          glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
          lineHeight={1.15}
          size={(t) => 44 * zoom}
          split="chars"
          stretch={112}
          tabular={true}
          text={v}
          unitGlyph={(t, u, units) => {
            const k = clamp((t - (0.6 + (floor(i / max(1, ncols)) + 1) * 0.1 + (i % max(1, ncols)) * 0.045)) / 0.36, 0, 1);
            const settled = floor(units * k + 0.000001);
            const shown = -floor(-(units * min(1, k * 1.6)));
            const f = floor(floor(t * rate + 0.000001) / 2);
            return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(50 + (i + max(1, ncols)) * 7919 + f, u - settled) * 40);
          }}
          weight={700}
          x={(t) => (i % max(1, ncols) === 0 ? 0 : 22 * zoom) + size('figure-text').w / 2}
          y={(t) => (floor(i / max(1, ncols)) + 1 === 0 ? 0 : 18 * zoom) + 44 * zoom * 0.575}
        />
        <Draw id="draw" in={[ref('figure-text')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
    ))}
  </Group>
);
