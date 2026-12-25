import TeaserCard1 from './card1.tsx';
import TeaserCard2 from './card2.tsx';
import TeaserCard3 from './card3.tsx';

export default () => (
  <Group id="root">
    <Rect id="team-ground" duration={3.0667} fill="#faf8fe" h={1080} w={1920} x={960} y={540} />
    <Group id="team-world">
      <Group id="card1@idle">
        <TeaserCard1
          id="card1"
          duration={3.0667}
          opacity={[
            { at: 0.366667, value: 0 },
            { at: 0.866667, value: 1, ease: 'out(2)' },
          ]}
          scale={[
            { at: 0.366667, value: 0.6 },
            { at: 0.966667, value: 1, ease: 'outBack(1.4)' },
          ]}
          x={480}
          y={(t) => sin((t + 2.6667 - 2.6667 + 0) * 1.884956 + 5) * 6 + 540}
        />
      </Group>
      <Text
        id="label1"
        align="center"
        color="{md.sys.color.on-primary}"
        duration={3.0667}
        size={48}
        split="chars"
        stagger={0.0333}
        text="托布"
        unitBlur={[
          { at: 0.566667, value: 12 },
          { at: 0.966667, value: 0, ease: 'out(3)' },
        ]}
        unitOpacity={[
          { at: 0.566667, value: 0 },
          { at: 0.966667, value: 1, ease: 'out(3)' },
        ]}
        weight={700}
        x={480}
        y={700}
      />
      <Group id="card2@idle">
        <TeaserCard2
          id="card2"
          duration={3.0667}
          opacity={[
            { at: 0.5, value: 0 },
            { at: 1, value: 1, ease: 'out(2)' },
          ]}
          scale={[
            { at: 0.5, value: 0.6 },
            { at: 1.1, value: 1, ease: 'outBack(1.4)' },
          ]}
          x={960}
          y={(t) => sin((t + 2.6667 - 2.6667 + 0) * 1.884956 + 5) * 6 + 540}
        />
      </Group>
      <Text
        id="label2"
        align="center"
        color="{md.sys.color.on-primary}"
        duration={3.0667}
        size={48}
        split="chars"
        stagger={0.0333}
        text="架构师"
        unitBlur={[
          { at: 0.7, value: 12 },
          { at: 1.1, value: 0, ease: 'out(3)' },
        ]}
        unitOpacity={[
          { at: 0.7, value: 0 },
          { at: 1.1, value: 1, ease: 'out(3)' },
        ]}
        weight={700}
        x={960}
        y={700}
      />
      <Group id="card3@idle">
        <TeaserCard3
          id="card3"
          duration={3.0667}
          opacity={[
            { at: 0.666667, value: 0 },
            { at: 1.166667, value: 1, ease: 'out(2)' },
          ]}
          scale={[
            { at: 0.666667, value: 0.6 },
            { at: 1.266667, value: 1, ease: 'outBack(1.4)' },
          ]}
          x={1440}
          y={(t) => sin((t + 2.6667 - 2.6667 + 0) * 1.884956 + 5) * 6 + 540}
        />
      </Group>
      <Text
        id="label3"
        align="center"
        color="{md.sys.color.on-primary}"
        duration={3.0667}
        size={48}
        split="chars"
        stagger={0.0333}
        text="测试工程师"
        unitBlur={[
          { at: 0.866667, value: 12 },
          { at: 1.266667, value: 0, ease: 'out(3)' },
        ]}
        unitOpacity={[
          { at: 0.866667, value: 0 },
          { at: 1.266667, value: 1, ease: 'out(3)' },
        ]}
        weight={700}
        x={1440}
        y={700}
      />
    </Group>
  </Group>
);
