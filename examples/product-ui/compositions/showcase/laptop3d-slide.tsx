import ShowcaseLap from './lap.tsx';

export default () => (
  <Group id="laptop3d-frame">
    <Rect id="laptop3d-ground" duration={6.7} fill="#eeedf6" h={1080} w={1920} />
    <Group id="laptop3d-world">
      <ShowcaseLap id="lap@time" duration={6.7} offset={0} time={(t) => min(t + 0, 5.9999)} x={-960} y={-540} />
    </Group>
  </Group>
);
