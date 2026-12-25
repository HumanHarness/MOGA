export const meta = {"title":"Tobs teaser"};

export default (
  <Composition id="teaser" background="{md.sys.color.surface}" duration={10.666667} fps={30} height={1080} width={1920}>
    <Group id="intro" duration={2.666667}>
      <Rect id="kicker" fill="{md.sys.color.primary}" h={14} radius={9999} w={220} x={960} y={380} />
      <Text
        id="headline"
        align="center"
        color="{md.sys.color.on-surface}"
        opacity={[{at: 0.3, value: 0}, {at: 0.8, value: 1, ease: 'outCubic'}]}
        size={160}
        text="Team of Bots"
        weight={700}
        x={960}
        y={540}
      />
      <Text
        id="sub"
        align="center"
        color="{md.sys.color.on-surface-variant}"
        size={56}
        start={0.4}
        text="一支会干活的团队"
        x={960}
        y={700}
      />
    </Group>
    <Group id="team" duration={2.666667} start={2.666667}>
      <Rect id="card1" fill="{md.sys.color.primary-container}" h={520} radius={48} w={420} x={480} y={540} />
      <Rect
        id="card2"
        fill="{md.sys.color.secondary-container}"
        h={520}
        radius={48}
        start={0.2}
        w={420}
        x={960}
        y={540}
      />
      <Rect
        id="card3"
        fill="{md.sys.color.tertiary-container}"
        h={520}
        radius={48}
        start={0.4}
        w={420}
        x={1440}
        y={540}
      />
    </Group>
    <Group id="action" duration={2.666667} start={5.333333}>
      <Text id="ask" align="center" color="{md.sys.color.on-surface}" size={72} text="帮我改这个" x={960} y={360} />
      <Rect
        id="cta"
        fill="{md.sys.color.primary}"
        h={140}
        radius={70}
        scale={[{at: 1, value: 1}, {at: 1.2, value: 0.94, spring: '{md.sys.motion.spring.expressive.spatial.fast}'}, {at: 1.6, value: 1, spring: '{md.sys.motion.spring.expressive.spatial.fast}'}]}
        w={480}
        x={960}
        y={640}
      />
    </Group>
    <Group id="endcard" duration={2.666667} start={8}>
      <Text
        id="logo"
        align="center"
        color="{md.sys.color.primary}"
        opacity={[{at: 0.3, value: 0}, {at: 0.45, value: 1, spring: '{md.sys.motion.spring.standard.effects.fast}'}]}
        size={160}
        text="Tobs"
        weight={800}
        x={960}
        y={480}
      />
      <Text
        id="url"
        align="center"
        color="{md.sys.color.on-surface-variant}"
        size={32}
        start={0.7}
        text="github.com/BotHarness/DeepSeekBot"
        x={960}
        y={640}
      />
    </Group>
  </Composition>
);
