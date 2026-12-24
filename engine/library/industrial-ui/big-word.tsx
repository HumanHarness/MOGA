// <big-word> (examples/industrial-ui/components/big-word): one word as large as the frame allows, in the widest,
// heaviest cut: its letters slam in from the right one after another and stop hard, the last `hollow` of them drawn
// hollow. A short Chinese line under it, an index at its top right and a row of segments filling one by one under
// everything (key `progress`, or leave it at -1 to fill over the element's time). Fills its box (`boxW` × `boxH`,
// which the converter passes, with the word as its `letters`, one item a character).
// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
  letters: { type: 'list', default: ['M', 'O', 'T', 'I', 'O', 'N'], group: 'Text' },
  hollow: { type: 'number', default: 1, min: 0, group: 'Look' },
  cn: { type: 'string', default: '', group: 'Text', translate: true },
  index: { type: 'string', default: '', group: 'Text' },
  segments: { type: 'number', default: 8, min: 1, max: 24, group: 'Look' },
  progress: { type: 'number', default: -1, min: -1, max: 1, group: 'Timing' },
  size: { type: 'number', default: 260, min: 40, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  boxW: { type: 'number', default: 1600, group: 'Box' },
  boxH: { type: 'number', default: 600, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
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
      <Row id="word" align="start" x={(t) => size('word').w / 2} y={(t) => boxH * 0.18 + size('word').h / 2}>
        {letters.map((letter, i) => (
          <Group
            id="letter"
            w={(t) => (i >= letters.length - max(0, floor(hollow + 0.5)) ? size('letter-hollow').w : size('letter-solid').w)}
            h={(t) => size * 0.8}
            x={(t) => (1 - ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - i * 0.045) / 0.36, 0, 1))) * 0.9 * boxW}
          >
            <Text
              id="letter-solid"
              when={i < letters.length - max(0, floor(hollow + 0.5))}
              text={letter}
              font="IU Saira"
              size={(t) => size}
              weight={900}
              stretch={125}
              lineHeight={0.8}
              color={ink}
              x={(t) => size('letter-solid').w / 2}
              y={(t) => (size * 0.8) / 2}
            />
            <Text
              id="letter-hollow"
              when={i >= letters.length - max(0, floor(hollow + 0.5))}
              text={letter}
              font="IU Saira"
              size={(t) => size}
              weight={900}
              stretch={125}
              lineHeight={0.8}
              color="transparent"
              stroke={ink}
              strokeWidth={(t) => 3 * (size / 260)}
              x={(t) => size('letter-hollow').w / 2}
              y={(t) => (size * 0.8) / 2}
            />
          </Group>
        ))}
      </Row>
      <Group
        id="cn-clip"
        when={!empty(cn)}
        clip
        x={0}
        y={(t) => boxH * 0.18 + size * 0.98 - 20}
        w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - 0.35) / 0.34, 0, 1)) * size('cn').w}
        h={(t) => size('cn').h + 40}
      >
        <Text
          id="cn"
          text={cn}
          font="Noto Sans SC"
          size={(t) => 44 * (size / 260)}
          weight={900}
          lineHeight={1.448}
          color={ink}
          x={(t) => size('cn').w / 2}
          y={(t) => 20 + size('cn').h / 2}
        />
      </Group>
      <Text
        id="index"
        when={!empty(index)}
        text={index}
        font="IU Saira"
        size={(t) => max(28 * (size / 260), 20)}
        weight={800}
        lineHeight={1.574}
        color={ink}
        stretch={112}
        tabular
        x={(t) => boxW - size('index').w / 2}
        y={(t) => size('index').h / 2}
        split="chars"
        glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
        unitGlyph={(t, u, units) => {
          const k = clamp((t - 0.2) / 0.36, 0, 1);
          const settled = floor(units * k + 0.000001);
          const shown = -floor(-(units * min(1, k * 1.6)));
          const f = floor(floor(t * rate + 0.000001) / 2);
          return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(3 * 7919 + f, u - settled) * 40);
        }}
      />
      <Repeat id="segments" count={(t) => max(1, floor(segments + 0.5))} columns={24} gap={0}>
        <Rect
          id="segment"
          fill="transparent"
          stroke={ink}
          strokeWidth={(t) => max(1, size / 260)}
          x={(t, i) =>
            i * ((boxW - (max(1, floor(segments + 0.5)) - 1) * 10 * (size / 260)) / max(1, floor(segments + 0.5)) + 10 * (size / 260)) +
            (boxW - (max(1, floor(segments + 0.5)) - 1) * 10 * (size / 260)) / max(1, floor(segments + 0.5)) / 2
          }
          y={(t) => boxH - 4 * (size / 260)}
          w={(t) => (boxW - (max(1, floor(segments + 0.5)) - 1) * 10 * (size / 260)) / max(1, floor(segments + 0.5)) - max(1, size / 260)}
          h={(t) => 8 * (size / 260) - max(1, size / 260)}
        />
      </Repeat>
      <Repeat id="fills" count={(t) => max(1, floor(segments + 0.5))} columns={24} gap={0}>
        <Rect
          id="fill"
          fill={ink}
          y={(t) => boxH - 4 * (size / 260)}
          h={(t) => 8 * (size / 260)}
          w={(t, i) =>
            (ease(
              'cubic-bezier(0.7, 0, 0.2, 1)',
              clamp(
                (progress < 0 ? clamp((t - 0.4) / max(0.5, (duration > 0 ? duration : 3) - 0.9), 0, 1) : clamp(progress, 0, 1)) *
                  max(1, floor(segments + 0.5)) -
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
                (progress < 0 ? clamp((t - 0.4) / max(0.5, (duration > 0 ? duration : 3) - 0.9), 0, 1) : clamp(progress, 0, 1)) *
                  max(1, floor(segments + 0.5)) -
                  i,
                0,
                1,
              ),
            ) *
              (boxW - (max(1, floor(segments + 0.5)) - 1) * 10 * (size / 260))) /
              max(1, floor(segments + 0.5)) /
              2
          }
        />
      </Repeat>
    </Group>
  </Group>
);
