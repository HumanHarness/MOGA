import TeaserCard1 from './card1.tsx';

export default () => (
  <Group id="root">
    <TeaserCard1
      id="card1"
      duration={3.0667}
      opacity={[
        { at: 0.366667, value: 0 },
        { at: 0.866667, value: 1, ease: '{video.motion.ease.fade}' },
      ]}
      scale={[
        { at: 0.366667, value: 0.6 },
        { at: 0.966667, value: 1, ease: '{video.motion.ease.pop}' },
      ]}
      x={480}
      y={540}
    />
  </Group>
);
