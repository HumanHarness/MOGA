export const params = {
  items: { type: 'list', default: ['Write a component', 'Keyframe its props', 'Lint and preview', 'Render the video'], group: 'Text', translate: true },
  delay: { type: 'number', default: 0.4, min: 0, group: 'Timing' },
  each: { type: 'number', default: 0.08, min: 0, group: 'Timing' },
  selected: { type: 'number', default: 0, group: 'Look' },
  boxW: { type: 'number', default: 900, min: 0, group: 'Box' },
};

export default () => (
  <Group id="root">
    <Rect
      id="pill"
      fill="{md.sys.color.secondary-container}"
      h={120}
      opacity={(t) => clamp(ease('{md.sys.motion.spring.expressive.effects.default}', t - delay - items.length * each, 1), 0, 1)}
      radius={60}
      w={(t) => boxW}
      x={(t) => boxW / 2}
      y={(t) => selected * 132 + 60}
    />
    {items.map((item, i) => (
      <Row
        id="row"
        align="center"
        gap={32}
        h={120}
        justify="start"
        opacity={(t) => clamp(ease('{md.sys.motion.spring.expressive.effects.default}', t - delay - i * each, 1), 0, 1)}
        paddingX={40}
        w={(t) => boxW}
        x={(t) => boxW / 2}
        y={(t) => i * 132 + 60 + (1 - ease('{md.sys.motion.spring.expressive.spatial.default}', t - delay - i * each, 1)) * 56}
      >
        <Layer id="avatar" h={84} w={84}>
          <Rect
            id="quiet"
            fill="{md.sys.color.tertiary-container}"
            h={84}
            opacity={(t) => (clamp(1 - abs(selected - i), 0, 1) > 0.5 ? 0 : 1)}
            radius={(t) => 16 + clamp(1 - abs(selected - i), 0, 1) * 26}
            rotate={(t) => clamp(1 - abs(selected - i), 0, 1) * 45}
            w={84}
            x={42}
            y={42}
          />
          <Rect
            id="picked"
            fill="{md.sys.color.primary}"
            h={84}
            opacity={(t) => (clamp(1 - abs(selected - i), 0, 1) > 0.5 ? 1 : 0)}
            radius={(t) => 16 + clamp(1 - abs(selected - i), 0, 1) * 26}
            rotate={(t) => clamp(1 - abs(selected - i), 0, 1) * 45}
            w={84}
            x={42}
            y={42}
          />
          <Draw id="draw" in={[ref('quiet'), ref('picked')]} />
          <Output id="out" in={ref('draw')} />
        </Layer>
        <Text id="text" color="{md.sys.color.on-surface}" font="flex" size={48} text={item} weight={500} />
      </Row>
    ))}
  </Group>
);
