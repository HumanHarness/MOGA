import TeaserTeamFootageIdle from './team-footage-idle.tsx';
import TeaserTeamGlowIdle from './team-glow-idle.tsx';
import TeaserCard1Idle from './card1-idle.tsx';
import TeaserCard2Idle from './card2-idle.tsx';
import TeaserCard3Idle from './card3-idle.tsx';
import TeaserTeamGrainIdle from './team-grain-idle.tsx';

export default () => (
  <Group id="root">
    <TeaserTeamFootageIdle id="team-footage@idle" duration={3.0667} y={(t) => sin((t + 2.6667 - 2.6667 + 0) * 1.884956 + 12) * 6} />
    <Layer id="team-shade@idle" duration={3.0667} y={(t) => sin((t + 2.6667 - 2.6667 + 0) * 1.884956 + 10) * 6}>
      <Rect id="team-shade" fill="{md.sys.color.scrim}" h={1080} opacity={0.8294} w={1920} x={960} y={540} />
      <Draw id="team-shade@idle-draw" in={[ref('team-shade')]} />
      <Output id="team-shade@idle-out" in={ref('team-shade@idle-draw')} />
    </Layer>
    <TeaserTeamGlowIdle id="team-glow@idle" duration={3.0667} y={(t) => sin((t + 2.6667 - 2.6667 + 0) * 1.884956 + 9) * 6} />
    <TeaserCard1Idle id="card1@idle" duration={3.0667} y={(t) => sin((t + 2.6667 - 2.6667 + 0) * 1.884956 + 5) * 6} />
    <Text
      id="label1"
      align="center"
      color="{md.sys.color.secondary-fixed}"
      duration={3.0667}
      size={token('video.type.headline')}
      split="chars"
      stagger={0.0333}
      text="托布"
      unitBlur={[
        { at: 0.566667, value: 12 },
        { at: 0.966667, value: 0, ease: '{video.motion.ease.char}' },
      ]}
      unitOpacity={[
        { at: 0.566667, value: 0 },
        { at: 0.966667, value: 1, ease: '{video.motion.ease.char}' },
      ]}
      weight={700}
      x={480}
      y={760}
    />
    <TeaserCard2Idle id="card2@idle" duration={3.0667} y={(t) => sin((t + 2.6667 - 2.6667 + 0) * 1.884956 + 5) * 6} />
    <Text
      id="label2"
      align="center"
      color="{md.sys.color.secondary-fixed}"
      duration={3.0667}
      size={token('video.type.headline')}
      split="chars"
      stagger={0.0333}
      text="架构师"
      unitBlur={[
        { at: 0.7, value: 12 },
        { at: 1.1, value: 0, ease: '{video.motion.ease.char}' },
      ]}
      unitOpacity={[
        { at: 0.7, value: 0 },
        { at: 1.1, value: 1, ease: '{video.motion.ease.char}' },
      ]}
      weight={700}
      x={960}
      y={760}
    />
    <TeaserCard3Idle id="card3@idle" duration={3.0667} y={(t) => sin((t + 2.6667 - 2.6667 + 0) * 1.884956 + 5) * 6} />
    <Text
      id="label3"
      align="center"
      color="{md.sys.color.secondary-fixed}"
      duration={3.0667}
      size={token('video.type.headline')}
      split="chars"
      stagger={0.0333}
      text="测试工程师"
      unitBlur={[
        { at: 0.866667, value: 12 },
        { at: 1.266667, value: 0, ease: '{video.motion.ease.char}' },
      ]}
      unitOpacity={[
        { at: 0.866667, value: 0 },
        { at: 1.266667, value: 1, ease: '{video.motion.ease.char}' },
      ]}
      weight={700}
      x={1440}
      y={760}
    />
    <Text
      id="tag1"
      align="left"
      color="{md.sys.color.tertiary-fixed}"
      duration={3.0667}
      font="mono"
      letterSpacing={0.1}
      opacity={[
        { at: 0.6, value: 0 },
        { at: 1.1, value: 1, ease: '{video.motion.ease.fade}' },
      ]}
      size={22}
      text="01 · CODE"
      w={220}
      weight={500}
      x={360}
      y={228}
    />
    <Text
      id="tag2"
      align="left"
      color="{md.sys.color.tertiary-fixed}"
      duration={3.0667}
      font="mono"
      letterSpacing={0.1}
      opacity={[
        { at: 0.733333, value: 0 },
        { at: 1.233333, value: 1, ease: '{video.motion.ease.fade}' },
      ]}
      size={22}
      text="02 · PLAN"
      w={220}
      weight={500}
      x={840}
      y={228}
    />
    <Text
      id="tag3"
      align="left"
      color="{md.sys.color.tertiary-fixed}"
      duration={3.0667}
      font="mono"
      letterSpacing={0.1}
      opacity={[
        { at: 0.866667, value: 0 },
        { at: 1.366667, value: 1, ease: '{video.motion.ease.fade}' },
      ]}
      size={22}
      text="03 · TEST"
      w={220}
      weight={500}
      x={1320}
      y={228}
    />
    <TeaserTeamGrainIdle id="team-grain@idle" duration={3.0667} y={(t) => sin((t + 2.6667 - 2.6667 + 0) * 1.884956 + 10) * 6} />
  </Group>
);
