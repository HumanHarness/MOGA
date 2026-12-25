import Circle from "@moga/m3e/circle.tsx";
import SoftBurst from "@moga/m3e/soft-burst.tsx";

export default () => (
  <Group id="root">
    <Rect
      id="tile"
      duration={4.5}
      fill="{md.sys.color.primary-container}"
      h={260}
      opacity={[{at: 0.3, value: 0}, {at: 0.533, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={32}
      scale={[{at: 0.3, value: 0.85}, {at: 0.737, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={260}
      x={640}
      y={470}
    />
    <Group id="mark">
      <Morph
        id="shape"
        duration={4.5}
        fill="#4e5e8c"
        opacity={[{at: 0.4, value: 0}, {at: 0.9, value: 1, ease: "out(2)"}]}
        progress={[{at: 0, value: 0}, {at: 0.6, value: 0}, {at: 0.633333, value: 0.1487}, {at: 0.666667, value: 0.4171}, {at: 0.7, value: 0.6598}, {at: 0.733333, value: 0.8319}, {at: 0.766667, value: 0.9354}, {at: 0.8, value: 0.9883}, {at: 0.833333, value: 1.01}, {at: 0.866667, value: 1.0152}, {at: 1, value: 1.0027}, {at: 1.066667, value: 1.0002}, {at: 1.9, value: 1}, {at: 4.466667, value: 1}]}
        rotate={[{at: 0, value: -60}, {at: 0.6, value: -60}, {at: 0.633333, value: -54.83}, {at: 0.666667, value: -43.99}, {at: 0.7, value: -32.16}, {at: 0.733333, value: -21.67}, {at: 0.766667, value: -13.41}, {at: 0.8, value: -7.4727}, {at: 0.833333, value: -3.5351}, {at: 0.866667, value: -1.1414}, {at: 0.9, value: 0.1594}, {at: 0.933333, value: 0.7468}, {at: 0.966667, value: 0.9087}, {at: 1, value: 0.8456}, {at: 1.133333, value: 0.2151}, {at: 1.266667, value: -0.0009}, {at: 2.433333, value: 0}, {at: 2.466667, value: 0}, {at: 2.733333, value: 0}, {at: 4.466667, value: 0}]}
        scale={1.7}
        x={640}
        y={470}
      >
        <Circle id="from" />
        <SoftBurst id="to" />
      </Morph>
    </Group>
    <Text
      id="word"
      align="center"
      color="{md.sys.color.on-surface}"
      duration={4.5}
      font="flex"
      letterSpacing={0}
      size={200}
      split="chars"
      stagger={0.07}
      text="MOGA"
      unitOpacity={[{at: 0.8, value: 0}, {at: 1.2, value: 1, ease: "out(3)"}]}
      unitWeight={[{at: 0.8, value: 100}, {at: 1.4, value: 800, spring: "{md.sys.motion.spring.expressive.spatial.slow}"}]}
      unitY={[{at: 0.8, value: 24}, {at: 1.2, value: 0, ease: "out(3)"}]}
      weight={800}
      x={1130}
      y={470}
    />
    <Text
      id="tagline"
      align="center"
      color="{md.sys.color.on-surface-variant}"
      duration={4.5}
      font="flex"
      size={48}
      split="chars"
      stagger={0.04}
      text="人的品味，好的反馈"
      unitOpacity={[{at: 1.4, value: 0}, {at: 1.8, value: 1, ease: "out(3)"}]}
      unitY={[{at: 1.4, value: 24}, {at: 1.8, value: 0, ease: "out(3)"}]}
      weight={600}
      x={960}
      y={760}
    />
  </Group>
);
