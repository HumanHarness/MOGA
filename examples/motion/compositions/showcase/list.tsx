import ListReveal from '@moga/motion/list-reveal.tsx';

export default () => (
  <Group id="root">
    <ListReveal
      id="list"
      active={[
        { at: 0, value: -1 },
        { at: 3.6, value: -1 },
        { at: 3.633333, value: -0.8513 },
        { at: 3.7, value: -0.3402 },
        { at: 3.733333, value: -0.1681 },
        { at: 3.8, value: -0.0117 },
        { at: 4.5, value: 0 },
        { at: 4.533333, value: 0.1487 },
        { at: 4.6, value: 0.6598 },
        { at: 4.666667, value: 0.9354 },
        { at: 4.766667, value: 1.0152 },
        { at: 5.4, value: 1 },
        { at: 5.433333, value: 1.1487 },
        { at: 5.5, value: 1.6598 },
        { at: 5.533333, value: 1.8319 },
        { at: 5.6, value: 1.9883 },
        { at: 6.7, value: 2 },
        { at: 7.466667, value: 2 },
      ]}
      duration={7.5}
      hold={3.2}
      marker="number"
      title="How it works"
      x={960}
      y={540}
    />
  </Group>
);
