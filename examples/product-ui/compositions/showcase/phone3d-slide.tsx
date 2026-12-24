import ShowcasePh from './ph.tsx';

export default () => (
  <Group id="phone3d-frame">
    <Rect id="phone3d-ground" duration={8.7} fill="#f4f3fa" h={1080} w={1920} />
    <Group id="phone3d-world">
      <ShowcasePh id="ph@time" duration={8.7} offset={0} time={(t) => min(t + 0, 7.9999)} x={-960} y={-540} />
    </Group>
  </Group>
);
