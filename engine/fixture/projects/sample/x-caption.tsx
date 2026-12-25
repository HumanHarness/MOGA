// Converted by engine/convert.ts from examples/sample, composition "x-caption". Do not edit; edit the source and convert again.
import XCaptionDot from "./x-caption/dot.tsx";

export default (
  <Composition
    id="x-caption"
    background="transparent"
    duration={3.6}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Rect
      id="chip"
      fill="{md.sys.color.tertiary-container}"
      h={96}
      opacity={[{at: 0.2, value: 0}, {at: 0.433, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}, {at: 3, value: 1}, {at: 3.4, value: 0, ease: "inOutSine"}]}
      radius={9999}
      scale={[{at: 0.2, value: 0.85}, {at: 0.637, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={640}
      x={960}
      y={[{at: 3, value: 950}, {at: 3.4, value: 974, ease: "inOutCubic"}]}
    />
    <XCaptionDot
      id="dot"
      opacity={[{at: 3, value: 1}, {at: 3.4, value: 0, ease: "inOutSine"}]}
      scale={[{at: 0.3, value: 0}, {at: 0.9, value: 1, ease: "outBack(1.4)"}]}
      x={710}
      y={950}
    />
    <Text
      id="say"
      align="center"
      color="{md.sys.color.on-tertiary-container}"
      font="flex"
      opacity={[{at: 3, value: 1}, {at: 3.4, value: 0, ease: "inOutSine"}]}
      size={40}
      split="chars"
      stagger={0.04}
      text="合成里的元素，一列看全"
      unitOpacity={[{at: 0.45, value: 0}, {at: 0.85, value: 1, ease: "out(3)"}]}
      unitY={[{at: 0.45, value: 24}, {at: 0.85, value: 0, ease: "out(3)"}]}
      weight={600}
      x={980}
      y={950}
    />
  </Composition>
);
