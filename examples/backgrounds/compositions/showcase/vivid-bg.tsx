import MeshGradient from '@moga/backgrounds/mesh-gradient.tsx';

export default () => (
  <Group id="root">
    <MeshGradient
      id="vivid-bg"
      c0="{md.sys.color.primary}"
      c1="{md.sys.color.tertiary}"
      c3="{md.sys.color.primary-container}"
      duration={4.2}
      flow={2}
      tone="vivid"
      x={960}
      y={540}
    />
  </Group>
);
