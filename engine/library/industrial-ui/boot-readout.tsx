// <boot-readout> (examples/industrial-ui/components/boot-readout): a heading over rows that come up one after another
// as a machine boots: an index tag, a wide label with its Chinese name, and under them a big value decoding (a
// Chinese one wiped on instead). Anchored at the top left of its box (`boxW` × `boxH`). The converter splits the
// stage's `rows` (`LABEL|中文|value`) into `labels` (`LABEL 中文`, an en and a thin space apart) and the values in `vals` or, when Chinese, `cjkVals`
// ("" in the other), with a tag for each row in `tags`.
// prettier-ignore
export const meta = {"preview":{"duration":4.5}};
export const params = {
  heading: { type: 'string', default: '// BOOT SEQUENCE 进程 · 冷启动', group: 'Text', translate: true },
  tags: { type: 'list', default: ['01', '02', '03', '04'], group: 'Text' },
  labels: { type: 'list', default: ['NAME  名称', 'VERSION  版本', 'DATE  日期', 'PARTS  部件'], group: 'Text', translate: true },
  vals: { type: 'list', default: ['industrial-ui', '1.0.0', '2026.12.04', ''], group: 'Text', translate: true },
  cjkVals: { type: 'list', default: ['', '', '', '16 个'], group: 'Text', translate: true },
  pace: { type: 'number', default: 0.9, min: 0.038, max: 4, group: 'Timing' },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  boxW: { type: 'number', default: 760, group: 'Box' },
  boxH: { type: 'number', default: 560, group: 'Box' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  rule: { type: 'color', default: 'light-dark(#D6D6D0, #333333)', group: 'Colour' },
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
        id="heading"
        text={heading}
        font="'IU Saira', 'Noto Sans SC'"
        weight={600}
        stretch={125}
        upper
        letterSpacing={0.14}
        size={(t) => max(24 * zoom, 20)}
        lineHeight={1.574}
        color={ink}
        x={(t) => size('heading').w / 2}
        y={(t) => max(24 * zoom, 20) * 0.812}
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
      <Group id="lines">
        {tags.map((tag, i) => (
          <Rect
            id="line"
            fill={rule}
            h={1}
            y={(t) =>
              max(24 * zoom, 20) * 1.599 +
              26 * zoom +
              i * (28 * zoom + max(24 * zoom, 20) * 1.599 + 4 * zoom + 76 * 0.8 * zoom * 1.15) +
              (28 * zoom + max(24 * zoom, 20) * 1.599 + 4 * zoom + 76 * 0.8 * zoom * 1.15) -
              0.5
            }
            w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (0.3 + i * pace) + 0.05) / 0.42, 0, 1)) * boxW}
            x={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (0.3 + i * pace) + 0.05) / 0.42, 0, 1)) * boxW) / 2}
            opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.3 + i * pace)) / 0.32, 0, 1)) * 2, 0, 1)}
          />
        ))}
      </Group>
      <Group id="tags">
        {tags.map((tag, i) => (
          <Group
            id="tag"
            clip
            mask="inverse"
            y={(t) => max(24 * zoom, 20) * 1.599 + 26 * zoom + i * (28 * zoom + max(24 * zoom, 20) * 1.599 + 4 * zoom + 76 * 0.8 * zoom * 1.15) + 18 * zoom}
            w={(t) => 32 * zoom}
            h={(t) => 20 * zoom}
            opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.3 + i * pace)) / 0.32, 0, 1)) * 2, 0, 1)}
          >
            <Path id="tag-corner" d="M0,-1V0H-1Z" fill="#fff" x={(t) => 32 * zoom} y={(t) => 20 * zoom} scale={(t) => 6 * zoom} />
            <Rect id="tag-ground" fill={tagBg} x={(t) => 16 * zoom} y={(t) => 10 * zoom} w={(t) => 32 * zoom} h={(t) => 20 * zoom} />
            <Text
              id="tag-text"
              text={tag}
              font="IU Saira"
              weight={700}
              stretch={112}
              size={(t) => max(20 * zoom, 20)}
              lineHeight={1.574}
              color={tagFg}
              x={(t) => 16 * zoom}
              y={(t) => 10 * zoom}
            />
          </Group>
        ))}
      </Group>
      {labels.map((lab, i) => (
        <Text
          id="lab"
          text={lab}
          font="'IU Saira', 'Noto Sans SC'"
          weight={600}
          stretch={125}
          upper
          letterSpacing={0.14}
          size={(t) => max(24 * zoom, 20)}
          lineHeight={1.574}
          color={ink2}
          x={(t) => 62 * zoom + size('lab').w / 2}
          y={(t) =>
            max(24 * zoom, 20) * 1.599 +
            26 * zoom +
            i * (28 * zoom + max(24 * zoom, 20) * 1.599 + 4 * zoom + 76 * 0.8 * zoom * 1.15) +
            14 * zoom +
            max(24 * zoom, 20) * 0.812
          }
          opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.3 + i * pace)) / 0.32, 0, 1)) * 2, 0, 1)}
          split="chars"
          glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
          unitGlyph={(t, u, units) => {
            const n = max(1, len(lab) - (unitsOf(lab) - words(lab)) - 1);
            const k = clamp((t - (0.3 + i * pace)) / 0.3, 0, 1);
            const settled = floor(n * k + 0.000001);
            const shown = -floor(-(n * min(1, k * 1.6)));
            const f = floor(floor(t * rate + 0.000001) / 2);
            return k >= 1 || u < settled || u >= n ? -1 : u >= shown ? -2 : floor(seeded((11 + i) * 7919 + f, u - settled) * 40);
          }}
        />
      ))}
      {vals.map((val, i) => (
        <Text
          id="val"
          text={val}
          font="IU Saira"
          weight={700}
          stretch={112}
          size={(t) => 76 * 0.8 * zoom}
          lineHeight={1.15}
          color={ink}
          x={(t) => 62 * zoom + size('val').w / 2}
          y={(t) =>
            max(24 * zoom, 20) * 1.599 +
            26 * zoom +
            i * (28 * zoom + max(24 * zoom, 20) * 1.599 + 4 * zoom + 76 * 0.8 * zoom * 1.15) +
            18 * zoom +
            max(24 * zoom, 20) * 1.599 +
            76 * 0.8 * zoom * 0.575
          }
          opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.3 + i * pace)) / 0.32, 0, 1)) * 2, 0, 1)}
          split="chars"
          glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
          unitGlyph={(t, u, units) => {
            const k = clamp((t - (0.3 + i * pace) - 0.1) / 0.6, 0, 1);
            const settled = floor(units * k + 0.000001);
            const shown = -floor(-(units * min(1, k * 1.6)));
            const f = floor(floor(t * rate + 0.000001) / 2);
            return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(21 + i * 7919 + f, u - settled) * 40);
          }}
        />
      ))}
      {cjkVals.map((val, i) => (
        <Group
          id="cjk-val"
          clip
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
          w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - (0.3 + i * pace) + 0.1) / 0.4, 0, 1)) * size('cjk-val-text').w}
          h={(t) => 2 * (76 * 0.8 * zoom)}
          opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - (0.3 + i * pace)) / 0.32, 0, 1)) * 2, 0, 1)}
        >
          <Text
            id="cjk-val-text"
            text={val}
            font="'Noto Sans SC', 'IU Saira'"
            weight={900}
            size={(t) => 76 * 0.8 * zoom}
            lineHeight={1.15}
            color={ink}
            x={(t) => size('cjk-val-text').w / 2}
            y={(t) => 76 * 0.8 * zoom}
          />
        </Group>
      ))}
    </Group>
  </Group>
);
