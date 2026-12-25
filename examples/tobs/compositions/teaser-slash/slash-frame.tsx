import TeaserSlashFace from './face.tsx';
import TeaserSlashFace2 from './face-2.tsx';

export default () => (
  <Group id="root">
    <Rect id="slash-ground" duration={3.7333} fill="#faf8fe" h={1080} w={1920} x={960} y={540} />
    <Group id="slash-world">
      <Text
        id="ask"
        align="center"
        color="{md.sys.color.on-surface}"
        duration={3.7333}
        size={88}
        split="chars"
        stagger={0.0333}
        text="输入 /，挑一个 Skill"
        unitOpacity={[
          { at: 0.266667, value: 0 },
          { at: 0.666667, value: 1, ease: 'out(3)' },
        ]}
        unitY={[
          { at: 0.266667, value: 24 },
          { at: 0.666667, value: 0, ease: 'out(3)' },
        ]}
        weight={800}
        x={960}
        y={150}
      />
      <Group id="field">
        <TeaserSlashFace
          id="face"
          duration={3.7333}
          opacity={[
            { at: 0.4, value: 0 },
            { at: 0.9, value: 1, ease: 'out(2)' },
          ]}
          scale={2}
          x={960}
          y={[
            { at: 0.4, value: 360 },
            { at: 1.1, value: 300, ease: 'out(3)' },
          ]}
        />
      </Group>
      <Group id="menu">
        <TeaserSlashFace2
          id="face"
          duration={3.7333}
          opacity={[
            { at: 1.8, value: 0 },
            { at: 2.3, value: 1, ease: 'out(2)' },
          ]}
          scale={2}
          x={960}
          y={[
            { at: 1.8, value: 750 },
            { at: 2.5, value: 690, ease: 'out(3)' },
          ]}
        />
      </Group>
    </Group>
  </Group>
);
