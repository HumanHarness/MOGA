export const params = { measureW: { type: 'number', default: 0 } };

export default () => (
  <Group id="root">
    <Layer id="lock-art" scale={(t) => (120 * min(1, 1190.4 / max(1, measureW)) * 0.8) / 24}>
      <Path id="shackle" d="M7 11V8a5 5 0 0 1 10 0v3" stroke="{md.sys.color.on-surface-variant}" strokeWidth={2.2} />
      <Rect
        id="body"
        fill="{md.sys.color.on-surface-variant}"
        h={10}
        radius={2.5}
        stroke="{md.sys.color.on-surface-variant}"
        strokeWidth={2.2}
        w={14}
        x={12}
        y={16}
      />
      <Draw id="draw" in={[ref('shackle'), ref('body')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
