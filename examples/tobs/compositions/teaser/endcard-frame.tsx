export default () => (
  <Group id="root">
    <Rect id="endcard-ground" duration={2.6667} fill="#4e5e8c" h={1080} w={1920} />
    <Group id="endcard-world">
      <Layer id="logo@idle" duration={2.6667} x={-960} y={(t) => sin((t + 8 - 8 + 0) * 1.884956 + 4) * 6 - 540}>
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
        <Draw id="logo@idle-draw" in={[ref('logo')]} />
        <Output id="logo@idle-out" in={ref('logo@idle-draw')} />
      </Layer>
      <Text
        id="url"
        align="center"
        color="{md.sys.color.on-primary}"
        duration={2.6667}
        opacity={[
          { at: 0.7, value: 0 },
          { at: 1.6, value: 1, ease: 'out(2)' },
        ]}
        size={32}
        text="github.com/BotHarness/DeepSeekBot"
        weight={500}
        y={100}
      />
    </Group>
  </Group>
);
