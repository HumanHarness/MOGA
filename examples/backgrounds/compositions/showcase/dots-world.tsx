import ShowcaseDotsBg from './dots-bg.tsx';

export default () => (
  <Group id="root">
    <ShowcaseDotsBg id="dots-bg@time" duration={5} offset={0} time={(t) => min(t + 0, 4.5999)} />
    <Text
      id="dots-t"
      align="center"
      color="{md.sys.color.on-surface}"
      duration={5}
      opacity={[
        { at: 0.6, value: 0 },
        { at: 1.1, value: 1, ease: 'out(2)' },
      ]}
      size={112}
      split="words"
      stagger={0.0333}
      text="Every beat lands"
      weight={700}
      x={960}
      y={[
        { at: 0.6, value: 600 },
        { at: 1.3, value: 540, ease: 'out(3)' },
      ]}
    />
  </Group>
);
