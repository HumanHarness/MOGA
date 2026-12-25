export default () => (
  <Group id="root">
    <Rect id="action-ground" duration={3.1667} fill="#faf8fe" h={1080} w={1920} />
    <Layer id="action-world" duration={3.1667} x={-960} y={-540}>
      <Text
        id="ask"
        align="center"
        color="{md.sys.color.on-surface}"
        size={88}
        split="chars"
        stagger={0.0333}
        text="一句话，组一支小队"
        unitOpacity={[
          { at: 0.2, value: 0 },
          { at: 0.6, value: 1, ease: 'out(3)' },
        ]}
        unitY={[
          { at: 0.2, value: 24 },
          { at: 0.6, value: 0, ease: 'out(3)' },
        ]}
        weight={800}
        x={960}
        y={400}
      />
      <Text id="label" color="rgba(249, 248, 255, 1)" font="flex" lineHeight={1.3333} size={24} text="建一个技术小队" weight={400} />
      <Row
        id="cta"
        align="center"
        fill={[
          { at: 0, value: 'rgba(78, 94, 140, 1)' },
          { at: 1.4, value: 'rgba(78, 94, 140, 1)' },
          { at: 1.433333, value: 'rgba(88, 103, 147, 1)' },
          { at: 1.466667, value: 'rgba(94, 108, 151, 1)' },
          { at: 1.5, value: 'rgba(95, 109, 151, 1)' },
          { at: 1.666667, value: 'rgba(95, 109, 151, 1)' },
          { at: 1.733333, value: 'rgba(82, 98, 143, 1)' },
          { at: 1.766667, value: 'rgba(79, 95, 141, 1)' },
          { at: 1.8, value: 'rgba(78, 94, 140, 1)' },
          { at: 2.633333, value: 'rgba(78, 94, 140, 1)' },
        ]}
        gap={12}
        h={96}
        in={[ref('label')]}
        paddingX={48}
        radius={[
          { at: 0, value: 48 },
          { at: 1.4, value: 48 },
          { at: 1.433333, value: 28.52 },
          { at: 1.466667, value: 18.68 },
          { at: 1.5, value: 16.48 },
          { at: 1.533333, value: 16.08 },
          { at: 1.666667, value: 16 },
          { at: 1.7, value: 27.96 },
          { at: 1.733333, value: 40.23 },
          { at: 1.766667, value: 45.79 },
          { at: 1.8, value: 47.59 },
          { at: 1.833333, value: 48.01 },
          { at: 1.866667, value: 48.05 },
          { at: 2.4, value: 48 },
          { at: 2.633333, value: 48 },
        ]}
        scale={[
          { at: 0.5, value: 0 },
          { at: 1.1, value: 1, ease: 'outBack(1.4)' },
        ]}
        x={960}
        y={620}
      />
      <Draw id="action-world-draw" in={[ref('ask'), ref('cta')]} />
      <Output id="action-world-out" in={ref('action-world-draw')} />
    </Layer>
  </Group>
);
