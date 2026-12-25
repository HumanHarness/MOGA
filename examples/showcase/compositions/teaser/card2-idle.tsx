import TeaserCard2 from './card2.tsx';

export default () => (
  <Group id="root">
    <TeaserCard2
      id="card2"
      duration={3.0667}
      opacity={[
        { at: 0.5, value: 0 },
        { at: 1, value: 1, ease: '{video.motion.ease.fade}' },
      ]}
      scale={[
        { at: 0.5, value: 0.6 },
        { at: 1.1, value: 1, ease: '{video.motion.ease.pop}' },
      ]}
      x={960}
      y={540}
    />
  </Group>
);
