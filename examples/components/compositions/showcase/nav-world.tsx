import ShowcaseBar from './bar.tsx';

export default () => (
  <Group id="root">
    <Text
      id="nav-title"
      align="center"
      color="{md.sys.color.on-surface}"
      duration={4.5}
      size={48}
      split="words"
      stagger={0.0333}
      text="An indicator that stretches as it moves"
      unitBlur={[
        { at: 0.5, value: 10 },
        { at: 1.425, value: 0, spring: { stiffness: 100, damping: 1 } },
      ]}
      unitOpacity={[
        { at: 0.5, value: 0 },
        { at: 1.425, value: 1, spring: { stiffness: 100, damping: 1 } },
      ]}
      unitY={[
        { at: 0.5, value: 14 },
        { at: 1.425, value: 0, spring: { stiffness: 100, damping: 1 } },
      ]}
      weight={700}
      x={960}
      y={150}
    />
    <ShowcaseBar id="bar@time" duration={4.5} offset={0} time={(t) => min(t + 0, 3.9999)} />
  </Group>
);
