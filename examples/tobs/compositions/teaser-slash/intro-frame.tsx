export default () => (
  <Group id="root">
    <Rect id="intro-ground" duration={3.1667} fill="#faf8fe" h={1080} w={1920} x={960} y={540} />
    <Layer id="intro-world" duration={3.1667}>
      <Rect
        id="kicker"
        fill="{md.sys.color.primary}"
        h={14}
        radius={9999}
        w={[
          { at: 0.166667, value: 0 },
          { at: 0.528667, value: 220, spring: '{md.sys.motion.spring.expressive.spatial.fast}' },
        ]}
        x={960}
        y={380}
      />
      <Text
        id="headline"
        align="center"
        color="{md.sys.color.on-surface}"
        scale={[
          { at: 1.1, value: 1 },
          { at: 1.587, value: 1.04, spring: '{md.sys.motion.spring.standard.spatial.slow}' },
        ]}
        size={112}
        split="chars"
        stagger={0.0333}
        text="Skill，一个 / 就到"
        unitOpacity={[
          { at: 0.3, value: 0 },
          { at: 0.7, value: 1, ease: 'out(3)' },
        ]}
        unitY={[
          { at: 0.3, value: 24 },
          { at: 0.7, value: 0, ease: 'out(3)' },
        ]}
        weight={800}
        x={960}
        y={500}
      />
      <Text
        id="sub"
        align="center"
        color="{md.sys.color.on-surface-variant}"
        size={48}
        split="chars"
        stagger={0.0333}
        text="Tobs 新功能"
        unitBlur={[
          { at: 0.6, value: 12 },
          { at: 1, value: 0, ease: 'out(3)' },
        ]}
        unitOpacity={[
          { at: 0.6, value: 0 },
          { at: 1, value: 1, ease: 'out(3)' },
        ]}
        weight={500}
        x={960}
        y={620}
      />
      <Draw id="intro-world-draw" in={[ref('kicker'), ref('headline'), ref('sub')]} />
      <Output id="intro-world-out" in={ref('intro-world-draw')} />
    </Layer>
  </Group>
);
