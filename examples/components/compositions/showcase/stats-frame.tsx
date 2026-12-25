import ShowcaseStatsWorld from './stats-world.tsx';

export default () => (
  <Group id="root">
    <Rect id="stats-ground" duration={4.5} fill="#faf8fe" h={1080} w={1920} x={960} y={540} />
    <ShowcaseStatsWorld
      id="stats-world"
      blur={[
        { at: 0, value: 0 },
        { at: 4, value: 0 },
        { at: 4.033333, value: 1.08 },
        { at: 4.066667, value: 3.51 },
        { at: 4.1, value: 7.9 },
        { at: 4.133333, value: 14.05 },
        { at: 4.166667, value: 21.95 },
        { at: 4.2, value: 31.6 },
        { at: 4.233333, value: 40 },
        { at: 4.466667, value: 40 },
      ]}
      duration={4.5}
    />
  </Group>
);
