export const params = {
  letters: { type: 'list', default: ['M', 'O', 'T', 'I', 'O', 'N'], group: 'Text' },
  hollow: { type: 'number', default: 1, min: 0, group: 'Look' },
  cn: { type: 'string', default: '', group: 'Text', translate: true },
  index: { type: 'string', default: '', group: 'Text' },
  segments: { type: 'number', default: 8, min: 1, max: 24, group: 'Look' },
  progress: { type: 'number', default: -1, min: -1, max: 1, group: 'Timing' },
  size: { type: 'number', default: 260, min: 40, group: 'Look' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  boxW: { type: 'number', default: 1600, group: 'Box' },
  boxH: { type: 'number', default: 600, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Row id="word" align="start" x={(t) => size('word').w / 2} y={(t) => boxH * 0.18 + size('word').h / 2}>
      {letters.map((letter, i) => (
        <Layer
          id="letter"
          h={(t) => size * 0.8}
          w={(t) => (i >= letters.length - max(0, floor(hollow + 0.5)) ? size('letter-hollow').w : size('letter-solid').w)}
          x={(t) => (1 - ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * 0.045) / 0.36, 0, 1))) * 0.9 * boxW}
        >
          <Text
            id="letter-solid"
            color={ink}
            font="IU Saira"
            lineHeight={0.8}
            size={(t) => size}
            stretch={125}
            text={letter}
            weight={900}
            when={i < letters.length - max(0, floor(hollow + 0.5))}
            x={(t) => size('letter-solid').w / 2}
            y={(t) => (size * 0.8) / 2}
          />
          <Text
            id="letter-hollow"
            color="transparent"
            font="IU Saira"
            lineHeight={0.8}
            size={(t) => size}
            stretch={125}
            stroke={ink}
            strokeWidth={(t) => 3 * (size / 260)}
            text={letter}
            weight={900}
            when={i >= letters.length - max(0, floor(hollow + 0.5))}
            x={(t) => size('letter-hollow').w / 2}
            y={(t) => (size * 0.8) / 2}
          />
          <Draw id="draw" in={[ref('letter-solid'), ref('letter-hollow')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
      ))}
    </Row>
    <Layer
      id="cn-clip"
      clip={true}
      h={(t) => size('cn').h + 40}
      w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.35) / 0.34, 0, 1)) * size('cn').w}
      when={!empty(cn)}
      x={0}
      y={(t) => boxH * 0.18 + size * 0.98 - 20}
    >
      <Text
        id="cn"
        color={ink}
        font="Noto Sans SC"
        lineHeight={1.448}
        size={(t) => 44 * (size / 260)}
        text={cn}
        weight={900}
        x={(t) => size('cn').w / 2}
        y={(t) => 20 + size('cn').h / 2}
      />
      <Draw id="draw" in={[ref('cn')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Text
      id="index"
      color={ink}
      font="IU Saira"
      glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
      lineHeight={1.574}
      size={(t) => max(28 * (size / 260), 20)}
      split="chars"
      stretch={112}
      tabular={true}
      text={index}
      unitGlyph={(t, u, units) => {
        const k = clamp((t - 0.2) / 0.36, 0, 1);
        const settled = floor(units * k + 0.000001);
        const shown = -floor(-(units * min(1, k * 1.6)));
        const f = floor(floor(t * rate + 0.000001) / 2);
        return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(3 * 7919 + f, u - settled) * 40);
      }}
      weight={800}
      when={!empty(index)}
      x={(t) => boxW - size('index').w / 2}
      y={(t) => size('index').h / 2}
    />
    <Repeat id="segments" columns={24} count={(t) => max(1, floor(segments + 0.5))} gap={0}>
      <Rect
        id="segment"
        fill="transparent"
        h={(t) => 8 * (size / 260) - max(1, size / 260)}
        stroke={ink}
        strokeWidth={(t) => max(1, size / 260)}
        w={(t) => (boxW - (max(1, floor(segments + 0.5)) - 1) * 10 * (size / 260)) / max(1, floor(segments + 0.5)) - max(1, size / 260)}
        x={(t, i) =>
          i * ((boxW - (max(1, floor(segments + 0.5)) - 1) * 10 * (size / 260)) / max(1, floor(segments + 0.5)) + 10 * (size / 260)) +
          (boxW - (max(1, floor(segments + 0.5)) - 1) * 10 * (size / 260)) / max(1, floor(segments + 0.5)) / 2
        }
        y={(t) => boxH - 4 * (size / 260)}
      />
    </Repeat>
    <Repeat id="fills" columns={24} count={(t) => max(1, floor(segments + 0.5))} gap={0}>
      <Rect
        id="fill"
        fill={ink}
        h={(t) => 8 * (size / 260)}
        w={(t, i) =>
          (ease(
            'cubic-bezier(0.7, 0, 0.2, 1)',
            clamp(
              (progress < 0 ? clamp((t - 0.4) / max(0.5, (duration > 0 ? duration : 3) - 0.9), 0, 1) : clamp(progress, 0, 1)) * max(1, floor(segments + 0.5)) -
                i,
              0,
              1,
            ),
          ) *
            (boxW - (max(1, floor(segments + 0.5)) - 1) * 10 * (size / 260))) /
          max(1, floor(segments + 0.5))
        }
        x={(t, i) =>
          i * ((boxW - (max(1, floor(segments + 0.5)) - 1) * 10 * (size / 260)) / max(1, floor(segments + 0.5)) + 10 * (size / 260)) +
          (ease(
            'cubic-bezier(0.7, 0, 0.2, 1)',
            clamp(
              (progress < 0 ? clamp((t - 0.4) / max(0.5, (duration > 0 ? duration : 3) - 0.9), 0, 1) : clamp(progress, 0, 1)) * max(1, floor(segments + 0.5)) -
                i,
              0,
              1,
            ),
          ) *
            (boxW - (max(1, floor(segments + 0.5)) - 1) * 10 * (size / 260))) /
            max(1, floor(segments + 0.5)) /
            2
        }
        y={(t) => boxH - 4 * (size / 260)}
      />
    </Repeat>
  </Group>
);
