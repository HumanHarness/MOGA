import TeaserIntroWorld from './intro-world.tsx';

export default () => (
  <Group id="root">
    <TeaserIntroWorld
      id="intro-world"
      blur={[
        { at: 0, value: 0 },
        { at: 2.666667, value: 0 },
        { at: 2.7, value: 1.41 },
        { at: 2.733333, value: 5.49 },
        { at: 2.766667, value: 12.35 },
        { at: 2.8, value: 21.95 },
        { at: 2.833333, value: 34.29 },
        { at: 2.866667, value: 40 },
        { at: 3.033333, value: 40 },
      ]}
      duration={3.0667}
    />
  </Group>
);
