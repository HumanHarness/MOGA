export const meta = { title: 'Tobs teaser' };

export default (
  <Composition id="teaser" width={1920} height={1080} fps={30} duration={10.666667} background="{md.sys.color.surface}">
    <Group id="intro" duration={2.666667}>
      <Rect id="kicker" x={960} y={380} w={220} h={14} radius={9999} fill="{md.sys.color.primary}" />
      <Text
        id="headline"
        text="Team of Bots"
        x={960}
        y={540}
        size={160}
        weight={700}
        color="{md.sys.color.on-surface}"
        align="center"
        opacity={[
          { at: 0.3, value: 0 },
          { at: 0.8, value: 1, ease: 'outCubic' },
        ]}
      />
      <Text id="sub" text="一支会干活的团队" x={960} y={700} size={56} color="{md.sys.color.on-surface-variant}" align="center" start={0.4} />
    </Group>
    <Group id="team" start={2.666667} duration={2.666667}>
      <Rect id="card1" x={480} y={540} w={420} h={520} radius={48} fill="{md.sys.color.primary-container}" />
      <Rect id="card2" x={960} y={540} w={420} h={520} radius={48} fill="{md.sys.color.secondary-container}" start={0.2} />
      <Rect id="card3" x={1440} y={540} w={420} h={520} radius={48} fill="{md.sys.color.tertiary-container}" start={0.4} />
    </Group>
    <Group id="action" start={5.333333} duration={2.666667}>
      <Text id="ask" text="帮我改这个" x={960} y={360} size={72} color="{md.sys.color.on-surface}" align="center" />
      <Rect
        id="cta"
        x={960}
        y={640}
        w={480}
        h={140}
        radius={70}
        fill="{md.sys.color.primary}"
        scale={[
          { at: 1, value: 1 },
          { at: 1.2, value: 0.94, spring: '{md.sys.motion.spring.expressive.spatial.fast}' },
          { at: 1.6, value: 1, spring: '{md.sys.motion.spring.expressive.spatial.fast}' },
        ]}
      />
    </Group>
    <Group id="endcard" start={8} duration={2.666667}>
      <Text
        id="logo"
        text="Tobs"
        x={960}
        y={480}
        size={160}
        weight={800}
        color="{md.sys.color.primary}"
        align="center"
        opacity={[
          { at: 0.3, value: 0 },
          { at: 0.45, value: 1, spring: '{md.sys.motion.spring.standard.effects.fast}' },
        ]}
      />
      <Text id="url" text="github.com/BotHarness/DeepSeekBot" x={960} y={640} size={32} color="{md.sys.color.on-surface-variant}" align="center" start={0.7} />
    </Group>
  </Composition>
);
