export default () => (
  <Group id="root">
    <Layer id="face" duration={3.8333} x={-170} y={-28}>
      <Rect
        id="field"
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
          { at: 0, value: 339 },
          { at: 0.6, value: 339 },
          { at: 0.666667, value: 338.25 },
          { at: 0.7, value: 338.09 },
          { at: 0.733333, value: 338.03 },
          { at: 1.2, value: 338 },
          { at: 3.3, value: 338 },
        ]}
        x={170}
        y={28}
      />
      <Rect
        id="label-plate"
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
        x={(t) => 16 + size('label').w / 2}
        y={[
          { at: 0, value: 28 },
          { at: 0.6, value: 28 },
          { at: 0.633333, value: 18.38 },
          { at: 0.666667, value: 5.3693 },
          { at: 0.7, value: 1.2895 },
          { at: 0.733333, value: -0.2356 },
          { at: 0.766667, value: -0.7561 },
          { at: 0.8, value: -0.9245 },
          { at: 0.866667, value: -1 },
          { at: 3.3, value: -1 },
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
        font="flex"
        size={[
          { at: 0, value: 16 },
          { at: 0.6, value: 16 },
          { at: 0.666667, value: 13.02 },
          { at: 0.7, value: 12.37 },
          { at: 0.733333, value: 12.12 },
          { at: 0.766667, value: 12.04 },
          { at: 0.866667, value: 12 },
          { at: 3.3, value: 12 },
        ]}
        text="发给 托布"
        weight={400}
        x={(t) => 16 + size('label').w / 2}
        y={[
          { at: 0, value: 28 },
          { at: 0.6, value: 28 },
          { at: 0.633333, value: 18.38 },
          { at: 0.666667, value: 5.3693 },
          { at: 0.7, value: 1.2895 },
          { at: 0.733333, value: -0.2356 },
          { at: 0.766667, value: -0.7561 },
          { at: 0.8, value: -0.9245 },
          { at: 0.866667, value: -1 },
          { at: 3.3, value: -1 },
        ]}
      />
      <Text
        id="value"
        color="rgba(48, 50, 59, 1)"
        font="flex"
        lineHeight={1.5}
        size={16}
        text="帮我看看这个 PR"
        typed={[
          { at: 0, value: 0 },
          { at: 0.833333, value: 0 },
          { at: 0.866667, value: 1 },
          { at: 0.933333, value: 1 },
          { at: 0.966667, value: 2 },
          { at: 1.033333, value: 2 },
          { at: 1.066667, value: 3 },
          { at: 1.133333, value: 3 },
          { at: 1.166667, value: 4 },
          { at: 1.233333, value: 4 },
          { at: 1.266667, value: 5 },
          { at: 1.333333, value: 5 },
          { at: 1.366667, value: 6 },
          { at: 1.433333, value: 6 },
          { at: 1.466667, value: 7 },
          { at: 1.533333, value: 7 },
          { at: 1.566667, value: 8 },
          { at: 1.633333, value: 8 },
          { at: 1.666667, value: 9 },
          { at: 3.3, value: 9 },
        ]}
        weight={400}
        x={(t) => 16 + size('value').w / 2}
        y={28}
      />
      <Rect
        id="caret"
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
        x={(t) => 18 + size('value').w}
        y={28}
      />
      <Draw id="face-draw" in={[ref('field'), ref('label-plate'), ref('label'), ref('value'), ref('caret')]} />
      <Output id="face-out" in={ref('face-draw')} />
    </Layer>
  </Group>
);
