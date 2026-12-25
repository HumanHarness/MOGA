import BootReadoutTag from './tag.tsx';

export const params = {
  heading: { type: 'string', default: '// BOOT SEQUENCE 进程 · 冷启动', group: 'Text', translate: true },
  tags: { type: 'list', default: ['01', '02', '03', '04'], group: 'Text' },
  labels: { type: 'list', default: ['NAME  名称', 'VERSION  版本', 'DATE  日期', 'PARTS  部件'], group: 'Text', translate: true },
  vals: { type: 'list', default: ['industrial-ui', '1.0.0', '2026.12.04', ''], group: 'Text', translate: true },
  cjkVals: { type: 'list', default: ['', '', '', '16 个'], group: 'Text', translate: true },
  pace: { type: 'number', default: 0.9, min: 0.038, max: 4, group: 'Timing' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  boxW: { type: 'number', default: 760, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  rule: { type: 'color', default: 'light-dark(#D6D6D0, #333333)', group: 'Colour' },
  tagBg: { type: 'color', default: 'light-dark(#161616, #3A3A3A)', group: 'Colour' },
  tagFg: { type: 'color', default: 'light-dark(#FFFFFF, #EDEDED)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Text
      id="heading"
      color={ink}
      font="'IU Saira', 'Noto Sans SC'"
      glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
      letterSpacing={0.14}
      lineHeight={1.574}
      size={(t) => max(24 * zoom, 20)}
      split="chars"
      stretch={125}
      text={heading}
      unitGlyph={(t, u, units) => {
        const k = clamp(t / 0.36, 0, 1);
        const settled = floor(units * k + 0.000001);
        const shown = -floor(-(units * min(1, k * 1.6)));
        const f = floor(floor(t * rate + 0.000001) / 2);
        return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(3 * 7919 + f, u - settled) * 40);
      }}
      upper={true}
      weight={600}
      x={(t) => size('heading').w / 2}
      y={(t) => max(24 * zoom, 20) * 0.812}
    />
    <Group id="lines">
      {tags.map((tag, i) => (
        <Rect
          id="line"
          fill={rule}
          h={1}
          opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.3 + i * pace)) / 0.32, 0, 1)) * 2, 0, 1)}
          w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (0.3 + i * pace) + 0.05) / 0.42, 0, 1)) * boxW}
          x={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (0.3 + i * pace) + 0.05) / 0.42, 0, 1)) * boxW) / 2}
          y={(t) =>
            max(24 * zoom, 20) * 1.599 +
            26 * zoom +
            i * (28 * zoom + max(24 * zoom, 20) * 1.599 + 4 * zoom + 76 * 0.8 * zoom * 1.15) +
            (28 * zoom + max(24 * zoom, 20) * 1.599 + 4 * zoom + 76 * 0.8 * zoom * 1.15) -
            0.5
          }
        />
      ))}
    </Group>
    <Group id="tags">
      {tags.map((tag, i) => (
        <BootReadoutTag
          id="tag"
          clip={true}
          h={(t) => 20 * zoom}
          opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.3 + i * pace)) / 0.32, 0, 1)) * 2, 0, 1)}
          tag={tag}
          tagBg={tagBg}
          tagFg={tagFg}
          w={(t) => 32 * zoom}
          y={(t) => max(24 * zoom, 20) * 1.599 + 26 * zoom + i * (28 * zoom + max(24 * zoom, 20) * 1.599 + 4 * zoom + 76 * 0.8 * zoom * 1.15) + 18 * zoom}
          zoom={zoom}
        />
      ))}
    </Group>
    {labels.map((lab, i) => (
      <Text
        id="lab"
        color={ink2}
        font="'IU Saira', 'Noto Sans SC'"
        glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
        letterSpacing={0.14}
        lineHeight={1.574}
        opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.3 + i * pace)) / 0.32, 0, 1)) * 2, 0, 1)}
        size={(t) => max(24 * zoom, 20)}
        split="chars"
        stretch={125}
        text={lab}
        unitGlyph={(t, u, units) => {
          const n = max(1, len(lab) - (unitsOf(lab) - words(lab)) - 1);
          const k = clamp((t - (0.3 + i * pace)) / 0.3, 0, 1);
          const settled = floor(n * k + 0.000001);
          const shown = -floor(-(n * min(1, k * 1.6)));
          const f = floor(floor(t * rate + 0.000001) / 2);
          return k >= 1 || u < settled || u >= n ? -1 : u >= shown ? -2 : floor(seeded((11 + i) * 7919 + f, u - settled) * 40);
        }}
        upper={true}
        weight={600}
        x={(t) => 62 * zoom + size('lab').w / 2}
        y={(t) =>
          max(24 * zoom, 20) * 1.599 +
          26 * zoom +
          i * (28 * zoom + max(24 * zoom, 20) * 1.599 + 4 * zoom + 76 * 0.8 * zoom * 1.15) +
          14 * zoom +
          max(24 * zoom, 20) * 0.812
        }
      />
    ))}
    {vals.map((val, i) => (
      <Text
        id="val"
        color={ink}
        font="IU Saira"
        glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
        lineHeight={1.15}
        opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.3 + i * pace)) / 0.32, 0, 1)) * 2, 0, 1)}
        size={(t) => 76 * 0.8 * zoom}
        split="chars"
        stretch={112}
        text={val}
        unitGlyph={(t, u, units) => {
          const k = clamp((t - (0.3 + i * pace) - 0.1) / 0.6, 0, 1);
          const settled = floor(units * k + 0.000001);
          const shown = -floor(-(units * min(1, k * 1.6)));
          const f = floor(floor(t * rate + 0.000001) / 2);
          return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(21 + i * 7919 + f, u - settled) * 40);
        }}
        weight={700}
        x={(t) => 62 * zoom + size('val').w / 2}
        y={(t) =>
          max(24 * zoom, 20) * 1.599 +
          26 * zoom +
          i * (28 * zoom + max(24 * zoom, 20) * 1.599 + 4 * zoom + 76 * 0.8 * zoom * 1.15) +
          18 * zoom +
          max(24 * zoom, 20) * 1.599 +
          76 * 0.8 * zoom * 0.575
        }
      />
    ))}
    {cjkVals.map((val, i) => (
      <Layer
        id="cjk-val"
        clip={true}
        h={(t) => 2 * (76 * 0.8 * zoom)}
        opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.3 + i * pace)) / 0.32, 0, 1)) * 2, 0, 1)}
        w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (0.3 + i * pace) + 0.1) / 0.4, 0, 1)) * size('cjk-val-text').w}
        x={(t) => 62 * zoom}
        y={(t) =>
          max(24 * zoom, 20) * 1.599 +
          26 * zoom +
          i * (28 * zoom + max(24 * zoom, 20) * 1.599 + 4 * zoom + 76 * 0.8 * zoom * 1.15) +
          18 * zoom +
          max(24 * zoom, 20) * 1.599 +
          76 * 0.8 * zoom * 0.575 -
          76 * 0.8 * zoom
        }
      >
        <Text
          id="cjk-val-text"
          color={ink}
          font="'Noto Sans SC', 'IU Saira'"
          lineHeight={1.15}
          size={(t) => 76 * 0.8 * zoom}
          text={val}
          weight={900}
          x={(t) => size('cjk-val-text').w / 2}
          y={(t) => 76 * 0.8 * zoom}
        />
        <Draw id="draw" in={[ref('cjk-val-text')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
    ))}
  </Group>
);
