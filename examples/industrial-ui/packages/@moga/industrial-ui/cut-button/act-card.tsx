export const params = {
  actLabel: { type: 'string', default: 'ACTION', group: 'Text', translate: true },
  actTitle: { type: 'string', default: '操作', group: 'Text', translate: true },
  actDone: { type: 'string', default: '✓ 已执行', group: 'Text', translate: true },
  pressAt: { type: 'number', default: 1.4, min: 0, group: 'Timing' },
  rate: { type: 'number', default: 60, min: 1, group: 'Clock' },
  boxW: { type: 'number', default: 640, group: 'Box' },
  ink: { type: 'color', default: 'light-dark(#161616, #EDEDED)', group: 'Colour' },
  ink2: { type: 'color', default: 'light-dark(#5C5C5C, #A3A3A3)', group: 'Colour' },
  chip: { type: 'color', default: 'light-dark(#E4E4E0, #2E2E2E)', group: 'Colour' },
  signal: { type: 'color', default: '#FFFA00', group: 'Colour' },
  onSignal: { type: 'color', default: '#161616', group: 'Colour' },
};

export default () => (
  <Group id="root">
    <Path id="act-corner" d="M-1,0H0V1Z" fill="#fff" off={true} scale={(t) => 30 * (boxW / 640)} x={(t) => 270 * (boxW / 640)} />
    <Layer id="act-card-shown" matte={ref('act-corner')} matteMode="inverse">
      <Rect
        id="act-ground"
        fill={chip}
        h={(t) => 200 * (boxW / 640)}
        w={(t) => 270 * (boxW / 640)}
        x={(t) => (270 * (boxW / 640)) / 2}
        y={(t) => (200 * (boxW / 640)) / 2}
      />
      <Rect
        id="act-fill"
        fill={signal}
        h={(t) => 200 * (boxW / 640)}
        w={(t) => ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt) / 0.28, 0, 1)) * (270 * (boxW / 640))}
        x={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt) / 0.28, 0, 1)) * (270 * (boxW / 640))) / 2}
        y={(t) => (200 * (boxW / 640)) / 2}
      />
      <Text
        id="act-label"
        color={ink2}
        font="IU Saira"
        glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
        letterSpacing={0.14}
        lineHeight={1.574}
        opacity={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt) / 0.28, 0, 1)) > 0.3 ? 0 : 1)}
        size={(t) => 20 * max(1, boxW / 640)}
        split="chars"
        stretch={125}
        text={actLabel}
        unitGlyph={(t, u, units) => {
          const k = clamp((t - 0.15) / 0.36, 0, 1);
          const settled = floor(units * k + 0.000001);
          const shown = -floor(-(units * min(1, k * 1.6)));
          const f = floor(floor(t * rate + 0.000001) / 2);
          return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(5 * 7919 + f, u - settled) * 40);
        }}
        upper={true}
        weight={600}
        x={(t) => 0.07 * (270 * (boxW / 640)) + size('act-label').w / 2}
        y={(t) => 22 * (boxW / 640) + size('act-label').h / 2}
      />
      <Text
        id="act-label-on"
        color={onSignal}
        font="IU Saira"
        glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
        letterSpacing={0.14}
        lineHeight={1.574}
        opacity={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt) / 0.28, 0, 1)) > 0.3 ? 1 : 0)}
        size={(t) => 20 * max(1, boxW / 640)}
        split="chars"
        stretch={125}
        text={actLabel}
        unitGlyph={(t, u, units) => {
          const k = clamp((t - 0.15) / 0.36, 0, 1);
          const settled = floor(units * k + 0.000001);
          const shown = -floor(-(units * min(1, k * 1.6)));
          const f = floor(floor(t * rate + 0.000001) / 2);
          return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(5 * 7919 + f, u - settled) * 40);
        }}
        upper={true}
        weight={600}
        x={(t) => 0.07 * (270 * (boxW / 640)) + size('act-label-on').w / 2}
        y={(t) => 22 * (boxW / 640) + size('act-label-on').h / 2}
      />
      <Text
        id="act-title"
        color={ink}
        font="Noto Sans SC"
        lineHeight={1.448}
        opacity={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt) / 0.28, 0, 1)) > 0.4 ? 0 : 1)}
        size={(t) => 44 * (boxW / 640)}
        text={actTitle}
        weight={900}
        x={(t) => 0.07 * (270 * (boxW / 640)) + size('act-title').w / 2}
        y={(t) => 56 * (boxW / 640) + size('act-title').h / 2}
      />
      <Text
        id="act-title-on"
        color={onSignal}
        font="Noto Sans SC"
        lineHeight={1.448}
        opacity={(t) => (ease('cubic-bezier(0.7, 0, 0.2, 1)', clamp((t - pressAt) / 0.28, 0, 1)) > 0.4 ? 1 : 0)}
        size={(t) => 44 * (boxW / 640)}
        text={actTitle}
        weight={900}
        x={(t) => 0.07 * (270 * (boxW / 640)) + size('act-title-on').w / 2}
        y={(t) => 56 * (boxW / 640) + size('act-title-on').h / 2}
      />
      <Text
        id="act-done"
        color={onSignal}
        font="Noto Sans SC"
        glyphs="ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#/<>=+"
        lineHeight={1.448}
        size={(t) => max(24 * (boxW / 640), 20)}
        split="chars"
        text={actDone}
        unitGlyph={(t, u, units) => {
          const k = clamp((t - pressAt - 0.18) / 0.36, 0, 1);
          const settled = floor(units * k + 0.000001);
          const shown = -floor(-(units * min(1, k * 1.6)));
          const f = floor(floor(t * rate + 0.000001) / 2);
          return k >= 1 || u < settled ? -1 : u >= shown ? -2 : floor(seeded(7 * 7919 + f, u - settled) * 40);
        }}
        weight={700}
        when={(t) => t >= pressAt + 0.18}
        x={(t) => 0.07 * (270 * (boxW / 640)) + size('act-done').w / 2}
        y={(t) => 146 * (boxW / 640) + size('act-done').h / 2}
      />
      <Draw
        id="draw"
        in={[ref('act-ground'), ref('act-fill'), ref('act-label'), ref('act-label-on'), ref('act-title'), ref('act-title-on'), ref('act-done')]}
      />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
