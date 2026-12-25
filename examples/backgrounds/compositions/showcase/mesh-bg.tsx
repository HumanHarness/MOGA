import MeshGradient from '@moga/backgrounds/mesh-gradient.tsx';

export default () => (
  <Group id="root">
    <MeshGradient
      id="mesh-bg"
      duration={4.5}
      energy={[
        { at: 0, value: 0 },
        { at: 2.4, value: 0 },
        { at: 2.433333, value: 0.0862 },
        { at: 2.566667, value: 0.7765 },
        { at: 2.666667, value: 0.981 },
        { at: 3.866667, value: 1 },
        { at: 3.9, value: 1 },
        { at: 4.166667, value: 1 },
        { at: 4.466667, value: 1 },
      ]}
      flow={1.5}
      x={960}
      y={540}
    />
  </Group>
);
