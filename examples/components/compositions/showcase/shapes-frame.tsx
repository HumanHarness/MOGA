import ShowcaseShapesWorld from './shapes-world.tsx';

export default () => (
  <Group id="root">
    <Rect id="shapes-ground" duration={4.5} fill="#faf8fe" h={1080} w={1920} x={960} y={540} />
    <ShowcaseShapesWorld
      id="shapes-world"
      blur={[
        { at: 0, value: 40 },
        { at: 0.266667, value: 40 },
        { at: 0.333333, value: 16.26 },
        { at: 0.366667, value: 8.32 },
        { at: 0.4, value: 3.51 },
        { at: 0.433333, value: 1.08 },
        { at: 0.466667, value: 0 },
        { at: 4.466667, value: 0 },
      ]}
      duration={4.5}
      x={[
        { at: 0, value: 76.8 },
        { at: 0.266667, value: 76.8 },
        { at: 0.3, value: 53.94 },
        { at: 0.333333, value: 31.21 },
        { at: 0.366667, value: 15.98 },
        { at: 0.4, value: 6.7424 },
        { at: 0.433333, value: 1.9977 },
        { at: 0.466667, value: 0.2497 },
        { at: 0.5, value: 0 },
        { at: 4.466667, value: 0 },
      ]}
    />
  </Group>
);
