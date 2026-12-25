import ShowcaseShape from './shape.tsx';

export default () => (
  <Group id="root">
    <ShowcaseShape id="shape" duration={4.5} x={960} y={440} />
    <Text
      id="caption"
      align="center"
      color="{md.sys.color.on-surface}"
      duration={4.5}
      size={56}
      text="Any shape your agent can write"
      typed={[
        { at: 0, value: 0 },
        { at: 0.9, value: 0 },
        { at: 0.966667, value: 0.6667 },
        { at: 1, value: 1.1111 },
        { at: 1.033333, value: 3 },
        { at: 1.133333, value: 4 },
        { at: 1.166667, value: 4.1111 },
        { at: 1.2, value: 6 },
        { at: 1.3, value: 7 },
        { at: 1.333333, value: 7.1111 },
        { at: 1.366667, value: 9 },
        { at: 1.466667, value: 10 },
        { at: 1.5, value: 10.11 },
        { at: 1.533333, value: 12 },
        { at: 1.633333, value: 13 },
        { at: 1.666667, value: 13.11 },
        { at: 1.7, value: 15 },
        { at: 1.8, value: 16 },
        { at: 1.833333, value: 16.11 },
        { at: 1.866667, value: 18 },
        { at: 1.966667, value: 19 },
        { at: 2, value: 19.11 },
        { at: 2.033333, value: 21 },
        { at: 2.133333, value: 22 },
        { at: 2.166667, value: 22.11 },
        { at: 2.2, value: 24 },
        { at: 2.3, value: 25 },
        { at: 2.333333, value: 25.11 },
        { at: 2.366667, value: 27 },
        { at: 2.466667, value: 28 },
        { at: 2.5, value: 28.11 },
        { at: 2.533333, value: 29.22 },
        { at: 2.6, value: 29.89 },
        { at: 2.633333, value: 30 },
        { at: 4.466667, value: 30 },
      ]}
      weight={700}
      x={960}
      y={800}
    />
  </Group>
);
