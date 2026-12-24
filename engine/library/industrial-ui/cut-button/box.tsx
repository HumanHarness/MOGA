import CutButtonActCard from './act-card.tsx';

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
  <Group id="root">
    <Group id="state">
      <Layer
        id="state-card"
        clip={true}
        h={(t) => 200 * (boxW / 640)}
        opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0) / 0.32, 0, 1)) * 1.6, 0, 1)}
        w={(t) => 270 * (boxW / 640)}
        y={(t) => (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0) / 0.32, 0, 1))) * 10 * (boxW / 640) + 0}
      >
        <Rect
          id="state-ground"
          fill={panel}
          h={(t) => 200 * (boxW / 640) - max(1, boxW / 640)}
          stroke={ink}
          strokeWidth={(t) => max(1, boxW / 640)}
          w={(t) => 270 * (boxW / 640) - max(1, boxW / 640)}
          x={(t) => (270 * (boxW / 640)) / 2}
          y={(t) => (200 * (boxW / 640)) / 2}
        />
        <Text
          id="state-label"
          color={ink2}
          font="IU Saira"
          glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
          letterSpacing={0.14}
          lineHeight={1.574}
          size={(t) => 20 * max(1, boxW / 640)}
          split="chars"
          stretch={125}
          text={stateLabel}
          unitGlyph={(t, u, units) => {
            const k = clamp((t - 0.05) / 0.36, 0, 1);
            const settled = floor(units * k + 0.000001);
            const shown = -floor(-(units * min(1, k * 1.6)));
            const f = floor(floor(t * rate + 0.000001) / 2);
            return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(3 * 7919 + f, u - settled) * 40);
          }}
          upper={true}
          weight={600}
          x={(t) => 0.07 * (270 * (boxW / 640)) + size('state-label').w / 2}
          y={(t) => 22 * (boxW / 640) + size('state-label').h / 2}
        />
        <Text
          id="state-title"
          color={ink}
          font="Noto Sans SC"
          lineHeight={1.448}
          size={(t) => 44 * (boxW / 640)}
          text={stateTitle}
          weight={900}
          x={(t) => 0.07 * (270 * (boxW / 640)) + size('state-title').w / 2}
          y={(t) => 56 * (boxW / 640) + size('state-title').h / 2}
        />
        <Text
          id="state-note"
          color={ink2}
          font="Noto Sans SC"
          lineHeight={1.448}
          size={(t) => max(24 * (boxW / 640), 20)}
          text={stateNote}
          weight={400}
          x={(t) => 0.07 * (270 * (boxW / 640)) + size('state-note').w / 2}
          y={(t) => 146 * (boxW / 640) + size('state-note').h / 2}
        />
        <Draw id="draw" in={[ref('state-ground'), ref('state-label'), ref('state-title'), ref('state-note')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
    </Group>
    <Group id="act">
      <CutButtonActCard
        id="act-card"
        actDone={actDone}
        actLabel={actLabel}
        actTitle={actTitle}
        boxW={boxW}
        chip={chip}
        clip={true}
        h={(t) => 200 * (boxW / 640)}
        ink={ink}
        ink2={ink2}
        onSignal={onSignal}
        opacity={(t) => clamp(ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.1) / 0.32, 0, 1)) * 1.6, 0, 1)}
        pressAt={pressAt}
        rate={rate}
        signal={signal}
        w={(t) => 270 * (boxW / 640)}
        x={(t) => boxW - 270 * (boxW / 640) + 0}
        y={(t) =>
          (1 - ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.1) / 0.32, 0, 1))) * 10 * (boxW / 640) +
          (t >= pressAt && t < pressAt + 0.1 ? 3 * (boxW / 640) : 0) +
          0
        }
      />
    </Group>
    <Text
      id="caption"
      color={ink}
      font="Noto Sans SC"
      lineHeight={1.448}
      opacity={(t) => ease('cubic-bezier(0.16, 1, 0.3, 1)', clamp((t - 0.3) / 0.4, 0, 1))}
      size={(t) => max(24 * (boxW / 640), 20)}
      text={caption}
      weight={700}
      x={(t) => 0 + size('caption').w / 2}
      y={(t) => 200 * (boxW / 640) + 34 * (boxW / 640) + size('caption').h / 2}
    />
    <Path
      id="pointer"
      d="M3 2 L3 20 L8 15.5 L11.5 22 L14.5 20.6 L11 14.2 L18 14.2 Z"
      fill={ink}
      opacity={(t) => clamp(ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt - 0.7) / 0.62, 0, 1)) * 3, 0, 1)}
      scale={(t) => (34 * (boxW / 640) * (t >= pressAt && t < pressAt + 0.1 ? 0.88 : 1)) / 24}
      stroke={panel}
      strokeWidth={1.4}
      when={pointer}
      x={(t) =>
        mix(
          boxW + 30 * (boxW / 640),
          boxW - 270 * (boxW / 640) + 270 * (boxW / 640) * 0.55,
          ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt - 0.7) / 0.62, 0, 1)),
        )
      }
      y={(t) => mix(boxH + 20 * (boxW / 640), 200 * (boxW / 640) * 0.62, ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt - 0.7) / 0.62, 0, 1)))}
    />
  </Group>
);
