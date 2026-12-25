import WordSwap from '@moga/kinetic-type/word-swap.tsx';

export default () => (
  <Group id="root">
    <WordSwap
      id="swap-el"
      duration={6}
      index={[
        { at: 0, value: 0 },
        { at: 1.6, value: 0 },
        { at: 1.633333, value: 0.1487 },
        { at: 1.7, value: 0.6598 },
        { at: 1.733333, value: 0.8319 },
        { at: 1.8, value: 0.9883 },
        { at: 2.9, value: 1 },
        { at: 3, value: 1 },
        { at: 3.033333, value: 1.1487 },
        { at: 3.1, value: 1.6598 },
        { at: 3.133333, value: 1.8319 },
        { at: 3.2, value: 1.9883 },
        { at: 4.3, value: 2 },
        { at: 5.966667, value: 2 },
      ]}
      look="pill"
      size={160}
      x={960}
      y={540}
    />
  </Group>
);
