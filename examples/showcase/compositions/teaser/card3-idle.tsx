import TeaserCard3 from './card3.tsx';

export default () => (
  <Group id="root">
    <TeaserCard3
      id="card3"
      duration={3.0667}
      opacity={[
        { at: 0.666667, value: 0 },
        { at: 1.166667, value: 1, ease: '{video.motion.ease.fade}' },
      ]}
      scale={[
        { at: 0.666667, value: 0.6 },
        { at: 1.266667, value: 1, ease: '{video.motion.ease.pop}' },
      ]}
      x={1440}
      y={540}
    />
  </Group>
);
