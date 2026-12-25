import TeaserTeamWorld from './team-world.tsx';

export default () => (
  <Group id="root">
    <Rect id="team-ground" duration={3.0667} fill="#000000" h={1080} w={1920} x={960} y={540} />
    <TeaserTeamWorld
      id="team-world"
      blur={[
        { at: 0, value: 40 },
        { at: 0.2, value: 40 },
        { at: 0.233333, value: 31.75 },
        { at: 0.266667, value: 16.26 },
        { at: 0.3, value: 6.86 },
        { at: 0.333333, value: 2.12 },
        { at: 0.366667, value: 0 },
        { at: 3.033333, value: 0 },
      ]}
      duration={3.0667}
      x={[
        { at: 0, value: 76.8 },
        { at: 0.2, value: 76.8 },
        { at: 0.233333, value: 60.97 },
        { at: 0.266667, value: 31.21 },
        { at: 0.3, value: 13.17 },
        { at: 0.333333, value: 3.9018 },
        { at: 0.366667, value: 0.4877 },
        { at: 0.4, value: 0 },
        { at: 3.033333, value: 0 },
      ]}
    />
  </Group>
);
