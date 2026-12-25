export default () => (
  <Group id="root">
    <Group id="postcard-postcard@idle">
      <Image
        id="postcard-postcard"
        duration={5.4}
        h={600}
        opacity={[{at: 0.3, value: 0}, {at: 0.8, value: 1, ease: "out(2)"}]}
        radius={16}
        src="media/postcard.webp"
        w={900}
        x={960}
        y={(t) => (sin((t + 0) * 1.884956 + 17) * 6) + 470}
      />
    </Group>
    <Rect
      id="say"
      duration={5.4}
      fill="{md.sys.color.tertiary-container}"
      h={88}
      opacity={[{at: 1, value: 0}, {at: 1.233, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={9999}
      scale={[{at: 1, value: 0.85}, {at: 1.437, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={560}
      x={960}
      y={900}
    />
    <Text
      id="say-t"
      align="center"
      color="{md.sys.color.on-tertiary-container}"
      duration={5.4}
      font="flex"
      size={38}
      split="chars"
      stagger={0.04}
      text="说一句，画面就动起来"
      unitOpacity={[{at: 1.2, value: 0}, {at: 1.6, value: 1, ease: "out(3)"}]}
      unitY={[{at: 1.2, value: 24}, {at: 1.6, value: 0, ease: "out(3)"}]}
      weight={600}
      x={960}
      y={900}
    />
  </Group>
);
