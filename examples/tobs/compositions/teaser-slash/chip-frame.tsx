import TeaserSlashLead from './lead.tsx';
import TeaserSlashClose from './close.tsx';
import TeaserSlashMsg from './msg.tsx';
import TeaserSlashSend from './send.tsx';

export default () => (
  <Group id="root">
    <Rect id="chip-ground" duration={3.8333} fill="#faf8fe" h={1080} w={1920} />
    <Group id="chip-world">
      <Text
        id="say"
        align="center"
        color="{md.sys.color.on-surface}"
        duration={3.8333}
        size={88}
        split="chars"
        stagger={0.0333}
        text="Skill 变成 chip，和消息一起发出"
        unitOpacity={[
          { at: 0.2, value: 0 },
          { at: 0.6, value: 1, ease: 'out(3)' },
        ]}
        unitY={[
          { at: 0.2, value: 24 },
          { at: 0.6, value: 0, ease: 'out(3)' },
        ]}
        weight={800}
        y={-370}
      />
      <Row
        id="skill"
        align="center"
        duration={3.8333}
        fill="rgba(221, 225, 249, 1)"
        h={32}
        paddingLeft={8}
        paddingRight={8}
        radius={8}
        scale={[
          { at: 0.4, value: 0 },
          { at: 1, value: 2.6, ease: 'outBack(1.4)' },
        ]}
        stroke="rgba(0, 0, 0, 0)"
        strokeWidth={1}
        x={-630}
        y={-80}
      >
        <TeaserSlashLead id="lead" clip={true} h={18} w={18} />
        <Rect id="gap" h={0} w={8} />
        <Text id="label" color="rgba(76, 81, 100, 1)" font="flex" lineHeight={1.4286} size={14} text="代码审查" weight={500} />
        <Rect id="close-gap" h={0} w={8} />
        <TeaserSlashClose id="close" h={18} w={18} />
      </Row>
      <TeaserSlashMsg
        id="msg"
        duration={3.8333}
        opacity={[
          { at: 0.6, value: 0 },
          { at: 1.1, value: 1, ease: 'out(2)' },
        ]}
        scale={2.6}
        x={30}
        y={-80}
      />
      <TeaserSlashSend
        id="send"
        duration={3.8333}
        scale={[
          { at: 1, value: 0 },
          { at: 1.6, value: 2.6, ease: 'outBack(1.4)' },
        ]}
        x={660}
        y={-80}
      />
      <Text
        id="reads"
        align="center"
        color="{md.sys.color.on-surface-variant}"
        duration={3.8333}
        size={48}
        split="chars"
        stagger={0.02}
        text="托布 读到 SKILL.md 和你的消息"
        unitBlur={[
          { at: 2.2, value: 12 },
          { at: 2.6, value: 0, ease: 'out(3)' },
        ]}
        unitOpacity={[
          { at: 2.2, value: 0 },
          { at: 2.6, value: 1, ease: 'out(3)' },
        ]}
        weight={500}
        y={180}
      />
    </Group>
  </Group>
);
