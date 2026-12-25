import ShowcaseCloudsBg from './clouds-bg.tsx';

export default () => (
  <Group id="root">
    <ShowcaseCloudsBg id="clouds-bg@time" duration={4.4} offset={0} time={(t) => min(t + 0, 3.9999)} />
    <Text
      id="clouds-t"
      align="center"
      color="{md.sys.color.on-surface}"
      duration={4.4}
      opacity={[
        { at: 0.5, value: 0 },
        { at: 1, value: 1, ease: 'out(2)' },
      ]}
      size={112}
      split="words"
      stagger={0.0333}
      text="Quiet texture"
      weight={700}
      x={960}
      y={[
        { at: 0.5, value: 600 },
        { at: 1.2, value: 540, ease: 'out(3)' },
      ]}
    />
  </Group>
);
