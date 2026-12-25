// Converted by engine/convert.ts from examples/sample, composition "el-ch4". Do not edit; edit the source and convert again.
import ElCh4Badge from "./el-ch4/badge.tsx";

export default (
  <Composition
    id="el-ch4"
    background="transparent"
    duration={4}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Group id="badge@clip">
      <Rect id="box" fill="#fff" h={0.01} off={true} w={0.01} x={-99999} y={-99999} />
      <ElCh4Badge
        id="badge"
        matte={ref("box")}
        opacity={[{at: 0.416667, value: 0}, {at: 0.436667, value: 1}, {at: 3.35, value: 1}, {at: 3.75, value: 0, ease: "inOutSine"}]}
        x={640}
        y={[{at: 3.35, value: 540}, {at: 3.75, value: 564, ease: "inOutCubic"}]}
      />
    </Group>
    <Group id="num@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 100000}, {at: 3.366667, value: 100000}, {at: 3.383333, value: 0.01}, {at: 3.983333, value: 0.01}]}
        off={true}
        w={[{at: 0, value: 100000}, {at: 3.366667, value: 100000}, {at: 3.383333, value: 0.01}, {at: 3.983333, value: 0.01}]}
        x={[{at: 0, value: 0}, {at: 3.366667, value: 0}, {at: 3.383333, value: -99999}, {at: 3.983333, value: -99999}]}
        y={[{at: 0, value: 0}, {at: 3.366667, value: 0}, {at: 3.383333, value: -99999}, {at: 3.983333, value: -99999}]}
      />
      <Text
        id="num"
        align="center"
        color="{md.sys.color.on-primary-container}"
        font="flex"
        matte={ref("box")}
        opacity={[{at: 3.083333, value: 1}, {at: 3.333333, value: 0}, {at: 3.35, value: 0}, {at: 3.75, value: 0, ease: "inOutSine"}]}
        scale={[{at: 1.166667, value: 0}, {at: 1.766667, value: 1, ease: "outBack(1.4)"}]}
        size={104}
        text="04"
        weight={800}
        x={640}
        y={540}
      />
    </Group>
    <Text
      id="title"
      align="left"
      color="{md.sys.color.on-surface}"
      font="flex"
      opacity={[{at: 3.4, value: 1}, {at: 3.8, value: 0, ease: "inOutSine"}]}
      size={110}
      split="chars"
      stagger={0.025}
      text="真实的样子"
      unitOpacity={[{at: 0.5, value: 0}, {at: 0.9, value: 1, ease: "out(3)"}]}
      unitY={[{at: 0.5, value: 24}, {at: 0.9, value: 0, ease: "out(3)"}]}
      w={900}
      weight={700}
      x={1290}
      y={[{at: 3.4, value: 490}, {at: 3.8, value: 514, ease: "inOutCubic"}]}
    />
    <Text
      id="sub"
      align="left"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 3.45, value: 1}, {at: 3.85, value: 0, ease: "inOutSine"}]}
      size={44}
      split="chars"
      stagger={0.04}
      text="最新版 MOGA 实录"
      unitBlur={[{at: 1.1, value: 10}, {at: 2.025, value: 0, spring: {stiffness: 100, damping: 1}}]}
      unitOpacity={[{at: 1.1, value: 0}, {at: 2.025, value: 1, spring: {stiffness: 100, damping: 1}}]}
      unitY={[{at: 1.1, value: 14}, {at: 2.025, value: 0, spring: {stiffness: 100, damping: 1}}]}
      w={900}
      weight={500}
      x={1290}
      y={612}
    />
  </Composition>
);
