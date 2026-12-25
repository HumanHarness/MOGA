export default () => (
  <Group id="root">
    <Rect
      id="field"
      duration={3.7333}
      h={[
        { at: 0, value: 55 },
        { at: 0.6, value: 55 },
        { at: 0.666667, value: 54.25 },
        { at: 0.7, value: 54.09 },
        { at: 0.733333, value: 54.03 },
        { at: 1.2, value: 54 },
        { at: 3.3, value: 54 },
      ]}
      radius={4}
      stroke={[
        { at: 0, value: 'rgba(121, 122, 132, 1)' },
        { at: 0.6, value: 'rgba(121, 122, 132, 1)' },
        { at: 0.633333, value: 'rgba(104, 111, 135, 1)' },
        { at: 0.666667, value: 'rgba(89, 101, 138, 1)' },
        { at: 0.7, value: 'rgba(82, 97, 139, 1)' },
        { at: 0.733333, value: 'rgba(79, 95, 140, 1)' },
        { at: 0.766667, value: 'rgba(78, 94, 140, 1)' },
        { at: 3.3, value: 'rgba(78, 94, 140, 1)' },
      ]}
      strokeWidth={[
        { at: 0, value: 1 },
        { at: 0.6, value: 1 },
        { at: 0.666667, value: 1.7452 },
        { at: 0.7, value: 1.9084 },
        { at: 0.733333, value: 1.9694 },
        { at: 1.2, value: 2 },
        { at: 3.3, value: 2 },
      ]}
      w={[
        { at: 0, value: 519 },
        { at: 0.6, value: 519 },
        { at: 0.666667, value: 518.25 },
        { at: 0.7, value: 518.09 },
        { at: 0.733333, value: 518.03 },
        { at: 1.2, value: 518 },
        { at: 3.3, value: 518 },
      ]}
    />
    <Layer id="icon" duration={3.7333} scale={1} x={-248} y={-12}>
      <Path
        id="p0"
        d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"
        stroke="rgba(93, 95, 104, 1)"
        strokeWidth={2}
      />
      <Path id="p1" d="m21.854 2.147-10.94 10.939" stroke="rgba(93, 95, 104, 1)" strokeWidth={2} />
      <Draw id="icon-draw" in={[ref('p0'), ref('p1')]} />
      <Output id="icon-out" in={ref('icon-draw')} />
    </Layer>
    <Rect
      id="label-plate"
      duration={3.7333}
      fill="rgba(250, 248, 254, 1)"
      h={[
        { at: 0, value: 24 },
        { at: 0.633333, value: 24 },
        { at: 0.666667, value: 16 },
        { at: 3.3, value: 16 },
      ]}
      opacity={[
        { at: 0, value: 0 },
        { at: 0.6, value: 0 },
        { at: 0.633333, value: 1 },
        { at: 3.3, value: 1 },
      ]}
      w={(t) => size('label').w + 8}
      x={(t) => 52 + size('label').w / 2 - 260}
      y={[
        { at: 0, value: 0 },
        { at: 0.6, value: 0 },
        { at: 0.633333, value: -9.62 },
        { at: 0.666667, value: -22.6307 },
        { at: 0.7, value: -26.7105 },
        { at: 0.733333, value: -28.2356 },
        { at: 0.766667, value: -28.7561 },
        { at: 0.8, value: -28.9245 },
        { at: 0.833333, value: -28.9772 },
        { at: 1.266667, value: -29 },
        { at: 3.3, value: -29 },
      ]}
    />
    <Text
      id="label"
      color={[
        { at: 0, value: 'rgba(93, 95, 104, 1)' },
        { at: 0.6, value: 'rgba(93, 95, 104, 1)' },
        { at: 0.633333, value: 'rgba(87, 95, 118, 1)' },
        { at: 0.666667, value: 'rgba(82, 94, 131, 1)' },
        { at: 0.7, value: 'rgba(79, 94, 137, 1)' },
        { at: 0.733333, value: 'rgba(78, 94, 139, 1)' },
        { at: 0.766667, value: 'rgba(78, 94, 140, 1)' },
        { at: 3.3, value: 'rgba(78, 94, 140, 1)' },
      ]}
      duration={3.7333}
      font="flex"
      size={[
        { at: 0, value: 16 },
        { at: 0.6, value: 16 },
        { at: 0.666667, value: 13.02 },
        { at: 0.7, value: 12.37 },
        { at: 0.733333, value: 12.12 },
        { at: 0.833333, value: 12 },
        { at: 1.266667, value: 12 },
        { at: 3.3, value: 12 },
      ]}
      text="发给 托布"
      weight={400}
      x={(t) => 52 + size('label').w / 2 - 260}
      y={[
        { at: 0, value: 0 },
        { at: 0.6, value: 0 },
        { at: 0.633333, value: -9.62 },
        { at: 0.666667, value: -22.6307 },
        { at: 0.7, value: -26.7105 },
        { at: 0.733333, value: -28.2356 },
        { at: 0.766667, value: -28.7561 },
        { at: 0.8, value: -28.9245 },
        { at: 0.833333, value: -28.9772 },
        { at: 1.266667, value: -29 },
        { at: 3.3, value: -29 },
      ]}
    />
    <Text
      id="value"
      color="rgba(48, 50, 59, 1)"
      duration={3.7333}
      font="flex"
      lineHeight={1.5}
      size={16}
      text="/"
      typed={[
        { at: 0, value: 0 },
        { at: 1.233333, value: 0 },
        { at: 1.266667, value: 1 },
        { at: 3.3, value: 1 },
      ]}
      weight={400}
      x={(t) => 52 + size('value').w / 2 - 260}
    />
    <Rect
      id="caret"
      duration={3.7333}
      fill="rgba(78, 94, 140, 1)"
      h={20}
      opacity={[
        { at: 0, value: 0 },
        { at: 0.966667, value: 0 },
        { at: 1, value: 1 },
        { at: 1.466667, value: 1 },
        { at: 1.5, value: 0 },
        { at: 1.966667, value: 0 },
        { at: 2, value: 1 },
        { at: 2.466667, value: 1 },
        { at: 2.5, value: 0 },
        { at: 2.966667, value: 0 },
        { at: 3, value: 1 },
        { at: 3.3, value: 1 },
      ]}
      w={2}
      x={(t) => 54 + size('value').w - 260}
    />
  </Group>
);
