import HalftoneDots from '@moga/backgrounds/halftone-dots.tsx';

export default () => (
  <Group id="root">
    <HalftoneDots
      id="ht-bg"
      clear={1}
      duration={4.6}
      flow={2}
      level={[
        { at: 0, value: 0.5 },
        { at: 2.6, value: 0.5 },
        { at: 2.833333, value: 0.3097 },
        { at: 3.8, value: 0.3 },
        { at: 4.566667, value: 0.3 },
      ]}
      x={960}
      y={540}
    />
  </Group>
);
