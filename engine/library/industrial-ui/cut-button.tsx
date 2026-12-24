// <cut-button> (examples/industrial-ui/components/cut-button): why a cut corner means "press me", shown side by side.
// On the left a square card that only shows a state; on the right a card with its top right corner cut off, an action.
// A pointer glides in and presses it at `pressAt`: the accent wipes across it from the left, the card dips, and its
// result line decodes in. A caption under both. Fills its box (`boxW` × `boxH`, about 640 × 300 reads well; the
// converter passes it and the palette's colours). Colours that change at the press are two copies crossing over.
// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
  stateLabel: { type: 'string', default: 'STATUS', group: 'Text', translate: true },
  stateTitle: { type: 'string', default: '状态', group: 'Text', translate: true },
  stateNote: { type: 'string', default: '不可点击，方角', group: 'Text', translate: true },
  actLabel: { type: 'string', default: 'ACTION', group: 'Text', translate: true },
  actTitle: { type: 'string', default: '操作', group: 'Text', translate: true },
  actDone: { type: 'string', default: '✓ 已执行', group: 'Text', translate: true },
  caption: { type: 'string', default: '切掉一个角的块可以按；正文和展示栏都是直角。', group: 'Text', translate: true },
  pressAt: { type: 'number', default: 1.4, min: 0, group: 'Timing' },
  pointer: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  exit: { type: 'string', default: 'none', group: 'Look' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  boxW: { type: 'number', default: 640, group: 'Box' },
  boxH: { type: 'number', default: 300, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#5C5C5C, #A3A3A3)', group: 'Colour' },
  panel: { type: 'color', default: 'light-dark(#FFFFFF, #222222)', group: 'Colour' },
  chip: { type: 'color', default: 'light-dark(#E4E4E0, #2E2E2E)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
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
      <Group
        id="state"
        x={0}
        y={(t) => (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0) / 0.32, 0, 1))) * 10 * (boxW / 640)}
        opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0) / 0.32, 0, 1)) * 1.6, 0, 1)}
      >
        <Group id="state-card" clip w={(t) => 270 * (boxW / 640)} h={(t) => 200 * (boxW / 640)}>
          <Rect
            id="state-ground"
            x={(t) => (270 * (boxW / 640)) / 2}
            y={(t) => (200 * (boxW / 640)) / 2}
            w={(t) => 270 * (boxW / 640) - max(1, boxW / 640)}
            h={(t) => 200 * (boxW / 640) - max(1, boxW / 640)}
            fill={panel}
            stroke={ink}
            strokeWidth={(t) => max(1, boxW / 640)}
          />
          <Text
            id="state-label"
            text={stateLabel}
            font="IU Saira"
            size={(t) => 20 * max(1, boxW / 640)}
            weight={600}
            letterSpacing={0.14}
            lineHeight={1.574}
            color={ink2}
            stretch={125}
            upper
            split="chars"
            glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
            unitGlyph={(t, u, units) => {
              const k = clamp((t - 0.05) / 0.36, 0, 1);
              const settled = floor(units * k + 0.000001);
              const shown = -floor(-(units * min(1, k * 1.6)));
              const f = floor(floor(t * rate + 0.000001) / 2);
              return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(3 * 7919 + f, u - settled) * 40);
            }}
            x={(t) => 0.07 * (270 * (boxW / 640)) + size('state-label').w / 2}
            y={(t) => 22 * (boxW / 640) + size('state-label').h / 2}
          />
          <Text
            id="state-title"
            text={stateTitle}
            font="Noto Sans SC"
            size={(t) => 44 * (boxW / 640)}
            weight={900}
            lineHeight={1.448}
            color={ink}
            x={(t) => 0.07 * (270 * (boxW / 640)) + size('state-title').w / 2}
            y={(t) => 56 * (boxW / 640) + size('state-title').h / 2}
          />
          <Text
            id="state-note"
            text={stateNote}
            font="Noto Sans SC"
            size={(t) => max(24 * (boxW / 640), 20)}
            weight={400}
            lineHeight={1.448}
            color={ink2}
            x={(t) => 0.07 * (270 * (boxW / 640)) + size('state-note').w / 2}
            y={(t) => 146 * (boxW / 640) + size('state-note').h / 2}
          />
        </Group>
      </Group>
      <Group
        id="act"
        x={(t) => boxW - 270 * (boxW / 640)}
        y={(t) =>
          (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.1) / 0.32, 0, 1))) * 10 * (boxW / 640) +
          (t >= pressAt && t < pressAt + 0.1 ? 3 * (boxW / 640) : 0)
        }
        opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.1) / 0.32, 0, 1)) * 1.6, 0, 1)}
      >
        <Group id="act-card" clip w={(t) => 270 * (boxW / 640)} h={(t) => 200 * (boxW / 640)} mask="inverse">
          <Path id="act-corner" d="M-1,0H0V1Z" fill="#fff" x={(t) => 270 * (boxW / 640)} scale={(t) => 30 * (boxW / 640)} />
          <Rect
            id="act-ground"
            x={(t) => (270 * (boxW / 640)) / 2}
            y={(t) => (200 * (boxW / 640)) / 2}
            w={(t) => 270 * (boxW / 640)}
            h={(t) => 200 * (boxW / 640)}
            fill={chip}
          />
          <Rect
            id="act-fill"
            fill={signal}
            y={(t) => (200 * (boxW / 640)) / 2}
            h={(t) => 200 * (boxW / 640)}
            w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt) / 0.28, 0, 1)) * (270 * (boxW / 640))}
            x={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt) / 0.28, 0, 1)) * (270 * (boxW / 640))) / 2}
          />
          <Text
            id="act-label"
            text={actLabel}
            font="IU Saira"
            size={(t) => 20 * max(1, boxW / 640)}
            weight={600}
            letterSpacing={0.14}
            lineHeight={1.574}
            color={ink2}
            stretch={125}
            upper
            split="chars"
            glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
            unitGlyph={(t, u, units) => {
              const k = clamp((t - 0.15) / 0.36, 0, 1);
              const settled = floor(units * k + 0.000001);
              const shown = -floor(-(units * min(1, k * 1.6)));
              const f = floor(floor(t * rate + 0.000001) / 2);
              return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(5 * 7919 + f, u - settled) * 40);
            }}
            x={(t) => 0.07 * (270 * (boxW / 640)) + size('act-label').w / 2}
            y={(t) => 22 * (boxW / 640) + size('act-label').h / 2}
            opacity={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt) / 0.28, 0, 1)) > 0.3 ? 0 : 1)}
          />
          <Text
            id="act-label-on"
            text={actLabel}
            font="IU Saira"
            size={(t) => 20 * max(1, boxW / 640)}
            weight={600}
            letterSpacing={0.14}
            lineHeight={1.574}
            color={onSignal}
            stretch={125}
            upper
            split="chars"
            glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
            unitGlyph={(t, u, units) => {
              const k = clamp((t - 0.15) / 0.36, 0, 1);
              const settled = floor(units * k + 0.000001);
              const shown = -floor(-(units * min(1, k * 1.6)));
              const f = floor(floor(t * rate + 0.000001) / 2);
              return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(5 * 7919 + f, u - settled) * 40);
            }}
            x={(t) => 0.07 * (270 * (boxW / 640)) + size('act-label-on').w / 2}
            y={(t) => 22 * (boxW / 640) + size('act-label-on').h / 2}
            opacity={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt) / 0.28, 0, 1)) > 0.3 ? 1 : 0)}
          />
          <Text
            id="act-title"
            text={actTitle}
            font="Noto Sans SC"
            size={(t) => 44 * (boxW / 640)}
            weight={900}
            lineHeight={1.448}
            color={ink}
            x={(t) => 0.07 * (270 * (boxW / 640)) + size('act-title').w / 2}
            y={(t) => 56 * (boxW / 640) + size('act-title').h / 2}
            opacity={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt) / 0.28, 0, 1)) > 0.4 ? 0 : 1)}
          />
          <Text
            id="act-title-on"
            text={actTitle}
            font="Noto Sans SC"
            size={(t) => 44 * (boxW / 640)}
            weight={900}
            lineHeight={1.448}
            color={onSignal}
            x={(t) => 0.07 * (270 * (boxW / 640)) + size('act-title-on').w / 2}
            y={(t) => 56 * (boxW / 640) + size('act-title-on').h / 2}
            opacity={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt) / 0.28, 0, 1)) > 0.4 ? 1 : 0)}
          />
          <Text
            id="act-done"
            when={(t) => t >= pressAt + 0.18}
            text={actDone}
            font="Noto Sans SC"
            size={(t) => max(24 * (boxW / 640), 20)}
            weight={700}
            lineHeight={1.448}
            color={onSignal}
            split="chars"
            glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
            unitGlyph={(t, u, units) => {
              const k = clamp((t - pressAt - 0.18) / 0.36, 0, 1);
              const settled = floor(units * k + 0.000001);
              const shown = -floor(-(units * min(1, k * 1.6)));
              const f = floor(floor(t * rate + 0.000001) / 2);
              return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(7 * 7919 + f, u - settled) * 40);
            }}
            x={(t) => 0.07 * (270 * (boxW / 640)) + size('act-done').w / 2}
            y={(t) => 146 * (boxW / 640) + size('act-done').h / 2}
          />
        </Group>
      </Group>
      <Text
        id="caption"
        text={caption}
        font="Noto Sans SC"
        size={(t) => max(24 * (boxW / 640), 20)}
        weight={700}
        lineHeight={1.448}
        color={ink}
        opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.3) / 0.4, 0, 1))}
        x={(t) => 0 + size('caption').w / 2}
        y={(t) => 200 * (boxW / 640) + 34 * (boxW / 640) + size('caption').h / 2}
      />
      <Path
        id="pointer"
        when={pointer}
        d="M3 2 L3 20 L8 15.5 L11.5 22 L14.5 20.6 L11 14.2 L18 14.2 Z"
        fill={ink}
        stroke={panel}
        strokeWidth={1.4}
        x={(t) =>
          mix(
            boxW + 30 * (boxW / 640),
            boxW - 270 * (boxW / 640) + 270 * (boxW / 640) * 0.55,
            ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt - 0.7) / 0.62, 0, 1)),
          )
        }
        y={(t) => mix(boxH + 20 * (boxW / 640), 200 * (boxW / 640) * 0.62, ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt - 0.7) / 0.62, 0, 1)))}
        scale={(t) => (34 * (boxW / 640) * (t >= pressAt && t < pressAt + 0.1 ? 0.88 : 1)) / 24}
        opacity={(t) => clamp(ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt - 0.7) / 0.62, 0, 1)) * 3, 0, 1)}
      />
    </Group>
  </Group>
);
