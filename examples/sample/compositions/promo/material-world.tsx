export default () => (
  <Group id="root">
    <Image
      id="coffee"
      duration={5.9}
      h={216}
      opacity={[{at: 0.3, value: 0}, {at: 0.533, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={16}
      scale={[{at: 0.3, value: 0.85}, {at: 0.737, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      src="media/coffee.webp"
      w={360}
      x={380}
      y={300}
    />
    <Image
      id="desk"
      duration={5.9}
      h={216}
      opacity={[{at: 0.466667, value: 0}, {at: 0.699667, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={16}
      scale={[{at: 0.466667, value: 0.85}, {at: 0.903667, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      src="media/desk.webp"
      w={360}
      x={380}
      y={540}
    />
    <Image
      id="street"
      duration={5.9}
      h={216}
      opacity={[{at: 0.633333, value: 0}, {at: 0.866333, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={16}
      scale={[{at: 0.633333, value: 0.85}, {at: 1.070333, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      src="media/street.webp"
      w={360}
      x={380}
      y={780}
    />
    <Group id="app@clip">
      <Rect id="box" duration={5.9} fill="#fff" h={684} off={true} radius={28} w={1120} x={1180} y={540} />
      <Video
        id="app"
        duration={5.9}
        h={684}
        matte={ref("box")}
        opacity={[{at: 0.9, value: 0}, {at: 1.133, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
        scale={[{at: 0.9, value: 0.85}, {at: 1.337, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
        src="media/app.webm"
        time={(t) => max(0, t - 0.9)}
        w={1120}
        x={1180}
        y={540}
      />
    </Group>
    <Rect
      id="say2"
      duration={5.9}
      fill="{md.sys.color.tertiary-container}"
      h={88}
      opacity={[{at: 1.4, value: 0}, {at: 1.633, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={9999}
      scale={[{at: 1.4, value: 0.85}, {at: 1.837, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={560}
      x={1180}
      y={960}
    />
    <Text
      id="say2-t"
      align="center"
      color="{md.sys.color.on-tertiary-container}"
      duration={5.9}
      font="flex"
      size={38}
      split="chars"
      stagger={0.04}
      text="点住一帧，说哪里要改"
      unitOpacity={[{at: 1.6, value: 0}, {at: 2, value: 1, ease: "out(3)"}]}
      unitY={[{at: 1.6, value: 24}, {at: 2, value: 0, ease: "out(3)"}]}
      weight={600}
      x={1180}
      y={960}
    />
  </Group>
);
