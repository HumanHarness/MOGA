export const params = {
  line1: { type: 'string', default: 'INDUSTRIAL', group: 'Text', translate: true },
  line2: { type: 'string', default: '-UI-KIT', group: 'Text', translate: true },
  sub: { type: 'string', default: '工业风格界面', group: 'Text', translate: true },
  subA: { type: 'string', default: '', group: 'Text' },
  subM: { type: 'string', default: '工业风格界面', group: 'Text' },
  subB: { type: 'string', default: '', group: 'Text' },
  noteEyebrow: { type: 'string', default: '// A MOTION KIT FOR MOGA', group: 'Text', translate: true },
  note: { type: 'string', default: '纸与墨、一种强调色、切角和细线\n给 MOGA 视频用的一套部件', group: 'Text', translate: true },
  url: { type: 'string', default: '', group: 'Text' },
  credits: { type: 'string', default: '', group: 'Text', translate: true },
  zoom: { type: 'number', default: 1, min: 0.3, max: 3, group: 'Look' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#55554F, #A8A8A8)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Layer id="slot1" clip={true} h={(t) => 0.94 * (152 * zoom)} w={(t) => size('line1').w + 0.2 * (152 * zoom)}>
      <Text
        id="line1"
        color={ink}
        font="IU Saira"
        letterSpacing={0.01}
        lineHeight={0.92}
        size={(t) => 152 * zoom}
        split="chars"
        stretch={125}
        text={line1}
        unitY={(t, u, units) => (1 - ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - u * 0.038) / 0.36, 0, 1))) * 1.04 * 0.92 * (152 * zoom)}
        weight={800}
        x={(t) => size('line1').w / 2}
        y={(t) => 0.46 * (152 * zoom)}
      />
      <Draw id="draw" in={[ref('line1')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer
      id="slot2"
      clip={true}
      h={(t) => 0.94 * (117.8 * zoom)}
      w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.22) / 0.46, 0, 1)) * (size('line2').w + 0.1 * (117.8 * zoom))}
      y={(t) => (empty(line1) ? 0.02 : 0.94) * (152 * zoom) + 4 * zoom}
    >
      <Text
        id="line2"
        color="transparent"
        font="IU Saira"
        letterSpacing={0.01}
        lineHeight={0.92}
        size={(t) => 117.8 * zoom}
        stretch={125}
        stroke={ink}
        strokeWidth={(t) => 2.4 * zoom}
        text={line2}
        weight={700}
        x={(t) => size('line2').w / 2}
        y={(t) => 0.46 * (117.8 * zoom)}
      />
      <Draw id="draw" in={[ref('line2')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="sub" opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.42) / 0.2, 0, 1))}>
      <Rect
        id="sub-mark"
        fill={signal}
        h={(t) => (empty(subM) ? 0 : 1.448 * (50.16 * zoom))}
        w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.5) / 0.45, 0, 1)) * (size('sub-m').w + 0.16 * (50.16 * zoom))}
        x={(t) =>
          size('sub-a').w -
          0.08 * (50.16 * zoom) +
          (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.5) / 0.45, 0, 1)) * (size('sub-m').w + 0.16 * (50.16 * zoom))) / 2
        }
        y={(t) =>
          (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
          (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
          34 * zoom +
          (max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h) -
            (empty(sub) ? 0 : 50.16 * zoom * 1.448)) /
            2 +
          0.724 * (50.16 * zoom)
        }
      />
      <Text
        id="sub-a"
        color={ink}
        font="'Noto Sans SC', 'IU Saira'"
        lineHeight={1.448}
        size={(t) => 50.16 * zoom}
        text={subA}
        weight={900}
        x={(t) => 0 + size('sub-a').w / 2}
        y={(t) =>
          (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
          (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
          34 * zoom +
          (max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h) -
            (empty(sub) ? 0 : 50.16 * zoom * 1.448)) /
            2 +
          0.724 * (50.16 * zoom)
        }
      />
      <Text
        id="sub-m"
        color={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.5) / 0.45, 0, 1)) > 0.45 ? onSignal : ink)}
        font="'Noto Sans SC', 'IU Saira'"
        lineHeight={1.448}
        size={(t) => 50.16 * zoom}
        text={subM}
        weight={900}
        x={(t) => size('sub-a').w + size('sub-m').w / 2}
        y={(t) =>
          (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
          (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
          34 * zoom +
          (max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h) -
            (empty(sub) ? 0 : 50.16 * zoom * 1.448)) /
            2 +
          0.724 * (50.16 * zoom)
        }
      />
      <Text
        id="sub-b"
        color={ink}
        font="'Noto Sans SC', 'IU Saira'"
        lineHeight={1.448}
        size={(t) => 50.16 * zoom}
        text={subB}
        weight={900}
        x={(t) => size('sub-a').w + size('sub-m').w + size('sub-b').w / 2}
        y={(t) =>
          (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
          (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
          34 * zoom +
          (max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h) -
            (empty(sub) ? 0 : 50.16 * zoom * 1.448)) /
            2 +
          0.724 * (50.16 * zoom)
        }
      />
      <Draw id="draw" in={[ref('sub-mark'), ref('sub-a'), ref('sub-m'), ref('sub-b')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Layer id="note" opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.72) / 0.4, 0, 1))}>
      <Text
        id="note-eyebrow"
        color={ink2}
        font="'IU Saira', 'Noto Sans SC'"
        glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
        letterSpacing={0.14}
        lineHeight={1.5}
        size={(t) => max(24 * zoom, 20)}
        split="chars"
        stretch={125}
        text={noteEyebrow}
        unitGlyph={(t, u, units) => {
          const k = clamp((t - 0.7) / 0.36, 0, 1);
          const settled = floor(units * k + 0.000001);
          const shown = -floor(-(units * min(1, k * 1.6)));
          const f = floor(floor(t * rate + 0.000001) / 2);
          return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(17 * 7919 + f, u - settled) * 40);
        }}
        upper={true}
        weight={600}
        x={(t) => (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w + 28 * zoom) + size('note-eyebrow').w / 2}
        y={(t) =>
          empty(note)
            ? -9999
            : (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
              (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
              34 * zoom +
              (max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h) -
                (empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)) /
                2 +
              0.75 * max(24 * zoom, 20)
        }
      />
      <Text
        id="note-text"
        align="left"
        anchorX="50%"
        color={ink2}
        font="'Noto Sans SC', 'IU Saira'"
        lineHeight={1.5}
        size={(t) => max(28 * zoom, 20)}
        text={note}
        weight={400}
        x={(t) => (empty(sub) ? 0 : size('sub-a').w + size('sub-m').w + size('sub-b').w + 28 * zoom) + size('note-text').w / 2}
        y={(t) =>
          (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
          (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
          34 * zoom +
          (max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h) -
            (empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)) /
            2 +
          1.5 * max(24 * zoom, 20) +
          size('note-text').h / 2
        }
      />
      <Draw id="draw" in={[ref('note-eyebrow'), ref('note-text')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Text
      id="url"
      color={ink}
      font="'IU Saira', 'Noto Sans SC'"
      glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
      lineHeight={1.574}
      size={(t) => 32 * zoom}
      split="chars"
      text={url}
      unitGlyph={(t, u, units) => {
        const k = clamp((t - 0.8) / 0.4, 0, 1);
        const settled = floor(units * k + 0.000001);
        const shown = -floor(-(units * min(1, k * 1.6)));
        const f = floor(floor(t * rate + 0.000001) / 2);
        return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(19 * 7919 + f, u - settled) * 40);
      }}
      weight={700}
      x={(t) => size('url').w / 2}
      y={(t) =>
        (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
        (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
        (!empty(sub) || !empty(note)
          ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
          : 0) +
        30 * zoom +
        32 * zoom * 0.787
      }
    />
    <Text
      id="credits"
      align="left"
      anchorX="50%"
      color={ink2}
      font="'Noto Sans SC', 'IU Saira'"
      lineHeight={1.6}
      opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 1) / 0.4, 0, 1))}
      size={(t) => max(24 * zoom, 20)}
      text={credits}
      weight={400}
      x={(t) => size('credits').w / 2}
      y={(t) =>
        (empty(line1) ? 0.02 : 0.94) * (152 * zoom) +
        (empty(line2) ? 0 : 4 * zoom + 0.94 * (117.8 * zoom)) +
        (!empty(sub) || !empty(note)
          ? 34 * zoom + max(empty(sub) ? 0 : 50.16 * zoom * 1.448, empty(note) ? 0 : max(24 * zoom, 20) * 1.5 + size('note-text').h)
          : 0) +
        (empty(url) ? 0 : 30 * zoom + 32 * zoom * 1.574) +
        18 * zoom +
        size('credits').h / 2
      }
    />
  </Group>
);
