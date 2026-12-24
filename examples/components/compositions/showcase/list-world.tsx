import ShowcaseRows from './rows.tsx';

export default () => (
  <Group id="root">
    <Text
      id="list-title"
      align="center"
      color="{md.sys.color.on-surface}"
      duration={5}
      size={48}
      split="words"
      stagger={0.0333}
      text="Rows enter one after another"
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
    <ShowcaseRows id="rows@time" duration={5} offset={0} time={(t) => min(t + 0, 4.4999)} />
  </Group>
);
