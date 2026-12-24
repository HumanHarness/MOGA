export default () => (
  <Group id="root">
    <Rect id="endcard-ground" duration={3.3333} fill="#4e5e8c" h={1080} w={1920} />
    <Layer id="endcard-world" duration={3.3333} x={-960} y={-540}>
      <Text
        id="logo"
        align="center"
        color="{md.sys.color.on-primary}"
        letterSpacing={[
          { at: 0.3, value: -0.4 },
          { at: 0.525, value: 0, spring: '{md.sys.motion.spring.standard.spatial.fast}' },
        ]}
        opacity={[
          { at: 0.3, value: 0 },
          { at: 0.45, value: 1, spring: '{md.sys.motion.spring.standard.effects.fast}' },
        ]}
        size={160}
        text="Tobs"
        weight={800}
        x={960}
        y={480}
      />
      <Text
        id="where"
        align="center"
        color="{md.sys.color.on-primary}"
        scale={[
          { at: 1.6, value: 1 },
          { at: 2.087, value: 1.04, spring: '{md.sys.motion.spring.standard.spatial.slow}' },
        ]}
        size={48}
        split="chars"
        stagger={0.0333}
        text="桌面、手机和 CLI 都能用 /"
        unitBlur={[
          { at: 0.7, value: 12 },
          { at: 1.1, value: 0, ease: 'out(3)' },
        ]}
        unitOpacity={[
          { at: 0.7, value: 0 },
          { at: 1.1, value: 1, ease: 'out(3)' },
        ]}
        weight={500}
        x={960}
        y={640}
      />
      <Draw id="endcard-world-draw" in={[ref('logo'), ref('where')]} />
      <Output id="endcard-world-out" in={ref('endcard-world-draw')} />
    </Layer>
  </Group>
);
