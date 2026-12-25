import TeaserSparksIdle from './sparks-idle.tsx';
import TeaserEndcardGrainIdle from './endcard-grain-idle.tsx';

export default () => (
  <Group id="root">
    <Rect id="endcard-ground" duration={2.6667} fill="#000000" h={1080} w={1920} x={960} y={540} />
    <Group id="endcard-world">
      <TeaserSparksIdle id="sparks@idle" duration={2.6667} y={(t) => sin((t + 8 - 8 + 0) * 1.884956 + 6) * 6} />
      <Image
        id="aurora"
        duration={2.6667}
        h={1080}
        opacity={0.75}
        scale={[
          { at: 0, value: 1.12 },
          { at: 2.667, value: 1 },
        ]}
        src="media/aurora.webp"
        w={1920}
        x={960}
        y={540}
      />
      <Image
        id="endcard-glow"
        duration={2.6667}
        h={1100}
        opacity={[
          { at: 0.2, value: 0 },
          { at: 1.1, value: 1, ease: '{video.motion.ease.fade-slow}' },
        ]}
        src="media/violet.webp"
        w={1100}
        x={960}
        y={480}
      />
      <Text
        id="logo"
        align="center"
        color="{md.sys.color.secondary-fixed}"
        duration={2.6667}
        font="flex"
        letterSpacing={[
          { at: 0.3, value: -0.4 },
          { at: 0.525, value: 0, spring: '{md.sys.motion.spring.standard.spatial.fast}' },
        ]}
        opacity={[
          { at: 0.3, value: 0 },
          { at: 0.45, value: 1, spring: '{md.sys.motion.spring.standard.effects.fast}' },
        ]}
        size={220}
        text="Tobs"
        weight={800}
        x={960}
        y={480}
      />
      <Text
        id="url"
        align="center"
        color="{md.sys.color.tertiary-fixed}"
        duration={2.6667}
        font="mono"
        opacity={[
          { at: 0.7, value: 0 },
          { at: 1.6, value: 1, ease: '{video.motion.ease.fade-slow}' },
        ]}
        size={token('video.type.body')}
        text="github.com/BotHarness/DeepSeekBot"
        weight={500}
        x={960}
        y={650}
      />
      <TeaserEndcardGrainIdle id="endcard-grain@idle" duration={2.6667} y={(t) => sin((t + 8 - 8 + 0) * 1.884956 + 13) * 6} />
    </Group>
  </Group>
);
