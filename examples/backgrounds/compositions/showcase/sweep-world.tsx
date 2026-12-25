import ShowcaseSweepBg from './sweep-bg.tsx';

export default () => (
  <Group id="root">
    <ShowcaseSweepBg id="sweep-bg@time" duration={5} offset={0} time={(t) => min(t + 0, 4.5999)} />
    <Text
      id="sweep-t"
      align="center"
      color="{md.sys.color.on-surface}"
      duration={5}
      opacity={[
        { at: 1.7, value: 0 },
        { at: 2.2, value: 1, ease: 'out(2)' },
      ]}
      size={112}
      split="words"
      stagger={0.0333}
      text="Catch the light"
      weight={700}
      x={960}
      y={[
        { at: 1.7, value: 600 },
        { at: 2.4, value: 540, ease: 'out(3)' },
      ]}
    />
  </Group>
);
