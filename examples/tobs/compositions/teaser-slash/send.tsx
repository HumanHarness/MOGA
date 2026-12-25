export default () => (
  <Group id="root">
    <Rect
      id="face"
      duration={3.8333}
      fill={[
        { at: 0, value: 'rgba(78, 94, 140, 1)' },
        { at: 2.1, value: 'rgba(78, 94, 140, 1)' },
        { at: 2.133333, value: 'rgba(88, 103, 147, 1)' },
        { at: 2.166667, value: 'rgba(94, 108, 151, 1)' },
        { at: 2.2, value: 'rgba(95, 109, 151, 1)' },
        { at: 2.366667, value: 'rgba(95, 109, 151, 1)' },
        { at: 2.433333, value: 'rgba(82, 98, 143, 1)' },
        { at: 2.5, value: 'rgba(78, 94, 140, 1)' },
        { at: 3.3, value: 'rgba(78, 94, 140, 1)' },
      ]}
      h={56}
      radius={[
        { at: 0, value: 28 },
        { at: 2.1, value: 28 },
        { at: 2.133333, value: 18.26 },
        { at: 2.166667, value: 13.34 },
        { at: 2.2, value: 12.24 },
        { at: 2.233333, value: 12.04 },
        { at: 2.366667, value: 12 },
        { at: 2.4, value: 17.98 },
        { at: 2.433333, value: 24.11 },
        { at: 2.466667, value: 26.9 },
        { at: 2.5, value: 27.8 },
        { at: 2.533333, value: 28 },
        { at: 2.566667, value: 28.02 },
        { at: 3.1, value: 28 },
        { at: 3.3, value: 28 },
      ]}
      w={56}
    />
    <Layer id="icon" duration={3.8333} scale={1}>
      <Path
        id="p0"
        d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"
        stroke="rgba(249, 248, 255, 1)"
        strokeWidth={2}
        x={-12}
        y={-12}
      />
      <Path id="p1" d="m21.854 2.147-10.94 10.939" stroke="rgba(249, 248, 255, 1)" strokeWidth={2} x={-12} y={-12} />
      <Draw id="icon-draw" in={[ref('p0'), ref('p1')]} />
      <Output id="icon-out" in={ref('icon-draw')} />
    </Layer>
  </Group>
);
