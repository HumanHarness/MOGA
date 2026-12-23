// <stagger-list> (examples/components/components/stagger-list): rows that enter one after another on M3E's expressive
// spatial spring, and a selection that moves between them (the layer keyframes `selected`, on any spring). Each row's
// avatar is a rounded square that turns into a circle, and a quarter, when its row is picked. Rows are 132 px apart
// from the top of its box (`boxW` × `boxH`, centred where it is placed), each as wide as the box.
// prettier-ignore
export const meta = {"preview":{"duration":4.5}};
export const params = {
  items: { type: 'list', default: ['Write a component', 'Keyframe its props', 'Lint and preview', 'Render the video'], group: 'Text', translate: true },
  delay: { type: 'number', default: 0.4, min: 0, group: 'Timing' },
  each: { type: 'number', default: 0.08, min: 0, group: 'Timing' },
  selected: { type: 'number', default: 0, group: 'Look' },
  boxW: { type: 'number', default: 900, min: 0, group: 'Box' },
  boxH: { type: 'number', default: 516, min: 0, group: 'Box' },
};

export default () => (
  <Group id="list" x={(t) => -boxW / 2} y={(t) => -boxH / 2}>
    <Rect
      id="pill"
      x={(t) => boxW / 2}
      y={(t) => selected * 132 + 60}
      w={(t) => boxW}
      h={120}
      radius={60}
      fill="{md.sys.color.secondary-container}"
      opacity={(t) => clamp(ease('{md.sys.motion.spring.expressive.effects.default}', t - delay - items.length * each, 1), 0, 1)}
    />
    {items.map((item, i) => (
      <Row
        id="row"
        x={(t) => boxW / 2}
        y={(t) => i * 132 + 60 + (1 - ease('{md.sys.motion.spring.expressive.spatial.default}', t - delay - i * each, 1)) * 56}
        w={(t) => boxW}
        h={120}
        paddingX={40}
        gap={32}
        align="center"
        justify="start"
        opacity={(t) => clamp(ease('{md.sys.motion.spring.expressive.effects.default}', t - delay - i * each, 1), 0, 1)}
      >
        <Group id="avatar" w={84} h={84}>
          <Rect
            id="quiet"
            x={42}
            y={42}
            w={84}
            h={84}
            radius={(t) => 16 + clamp(1 - abs(selected - i), 0, 1) * 26}
            rotate={(t) => clamp(1 - abs(selected - i), 0, 1) * 45}
            fill="{md.sys.color.tertiary-container}"
            opacity={(t) => (clamp(1 - abs(selected - i), 0, 1) > 0.5 ? 0 : 1)}
          />
          <Rect
            id="picked"
            x={42}
            y={42}
            w={84}
            h={84}
            radius={(t) => 16 + clamp(1 - abs(selected - i), 0, 1) * 26}
            rotate={(t) => clamp(1 - abs(selected - i), 0, 1) * 45}
            fill="{md.sys.color.primary}"
            opacity={(t) => (clamp(1 - abs(selected - i), 0, 1) > 0.5 ? 1 : 0)}
          />
        </Group>
        <Text id="text" text={item} font="flex" size={48} weight={500} color="{md.sys.color.on-surface}" />
      </Row>
    ))}
  </Group>
);
