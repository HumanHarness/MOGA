export const meta = {"title":"Title: a feeling becomes a rule"};

export default (
  <Composition
    id="el-type-lint"
    background="transparent"
    duration={5}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Text
      id="h"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      size={90}
      split="chars"
      stagger={0.03}
      text="Turn a feeling into a rule you can check."
      unitBlur={[{at: 0.2, value: 10}, {at: 1.125, value: 0, spring: {stiffness: 100, damping: 1}}]}
      unitOpacity={[{at: 0.2, value: 0}, {at: 1.125, value: 1, spring: {stiffness: 100, damping: 1}}]}
      unitY={[{at: 0.2, value: 14}, {at: 1.125, value: 0, spring: {stiffness: 100, damping: 1}}]}
      weight={700}
      x={960}
      y={400}
    />
    <Group id="k0@clip">
      <Rect
        id="box"
        fill="#fff"
        h={[{at: 0, value: 0.01}, {at: 1.983333, value: 0.01}, {at: 2, value: 0}, {at: 2.016667, value: 100000}, {at: 4.983333, value: 100000}]}
        off={true}
        w={[{at: 0, value: 0.01}, {at: 1.983333, value: 0.01}, {at: 2, value: 0}, {at: 2.016667, value: 100000}, {at: 4.983333, value: 100000}]}
        x={[{at: 0, value: -99999}, {at: 2, value: -99999}, {at: 2.016667, value: 0}, {at: 4.983333, value: 0}]}
        y={[{at: 0, value: -99999}, {at: 2, value: -99999}, {at: 2.016667, value: 0}, {at: 4.983333, value: 0}]}
      />
      <Rect
        id="k0"
        fill="{md.sys.color.error-container}"
        h={92}
        matte={ref("box")}
        opacity={[{at: 1.15, value: 0}, {at: 1.383, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
        radius={9999}
        scale={[{at: 0, value: 0.85}, {at: 1.15, value: 0.85}, {at: 1.166667, value: 0.8566}, {at: 1.183333, value: 0.8723}, {at: 1.216667, value: 0.9126}, {at: 1.233333, value: 0.9319}, {at: 1.25, value: 0.949}, {at: 1.266667, value: 0.9633}, {at: 1.283333, value: 0.9748}, {at: 1.3, value: 0.9837}, {at: 1.316667, value: 0.9903}, {at: 1.333333, value: 0.995}, {at: 1.35, value: 0.9983}, {at: 1.383333, value: 1.0015}, {at: 1.416667, value: 1.0023}, {at: 1.616667, value: 1}, {at: 2.216667, value: 1}, {at: 2.266667, value: 1}, {at: 2.3, value: 1}, {at: 3.2, value: 1}, {at: 3.216667, value: 0.9933}, {at: 3.25, value: 0.9703}, {at: 3.266667, value: 0.9621}, {at: 3.283333, value: 0.9567}, {at: 3.3, value: 0.9597}, {at: 3.333333, value: 0.9799}, {at: 3.35, value: 0.9879}, {at: 3.366667, value: 0.9933}, {at: 3.383333, value: 0.9965}, {at: 3.4, value: 0.9984}, {at: 3.45, value: 1}, {at: 3.816667, value: 1}, {at: 4.983333, value: 1}]}
        w={292}
        x={313.2}
        y={620}
      />
    </Group>
    <Text
      id="kt0"
      align="center"
      color="{md.sys.color.on-error-container}"
      font="flex"
      opacity={[{at: 2.066667, value: 0}, {at: 2.566667, value: 1, ease: "out(2)"}]}
      size={34}
      text={"One \"not good\""}
      weight={600}
      x={313.2}
      y={620}
    />
    <Rect
      id="ln0"
      fill="{md.sys.color.outline}"
      h={4}
      radius={2}
      w={[{at: 1.5, value: 0}, {at: 1.862, value: 60, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={503.2}
      y={620}
    />
    <Layer id="ar0" opacity={[{at: 1.65, value: 0}, {at: 2.15, value: 1, ease: "out(2)"}]} x={539.2} y={620}>
      <Path id="path" d="M4 3 L16 12 L4 21" stroke="{md.sys.color.outline}" strokeWidth={4} x={-10} y={-12} />
      <Draw id="ar0-draw" in={[ref("path")]} />
      <Output id="ar0-out" in={ref("ar0-draw")} />
    </Layer>
    <Rect
      id="k1"
      fill="{md.sys.color.primary-container}"
      h={92}
      opacity={[{at: 1.75, value: 0}, {at: 1.983, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={9999}
      scale={[{at: 1.75, value: 0.85}, {at: 2.187, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={513.6}
      x={816}
      y={620}
    />
    <Text
      id="kt1"
      align="center"
      color="{md.sys.color.on-primary-container}"
      font="mono"
      opacity={[{at: 1.833333, value: 0}, {at: 2.333333, value: 1, ease: "out(2)"}]}
      size={32}
      text="enter.overshoot ≤ 0.055"
      weight={600}
      x={816}
      y={620}
    />
    <Rect
      id="ln1"
      fill="{md.sys.color.outline}"
      h={4}
      radius={2}
      w={[{at: 2.1, value: 0}, {at: 2.462, value: 60, spring: "{md.sys.motion.spring.expressive.spatial.fast}"}]}
      x={1116.8}
      y={620}
    />
    <Layer id="ar1" opacity={[{at: 2.25, value: 0}, {at: 2.75, value: 1, ease: "out(2)"}]} x={1152.8} y={620}>
      <Path id="path" d="M4 3 L16 12 L4 21" stroke="{md.sys.color.outline}" strokeWidth={4} x={-10} y={-12} />
      <Draw id="ar1-draw" in={[ref("path")]} />
      <Output id="ar1-out" in={ref("ar1-draw")} />
    </Layer>
    <Rect
      id="k2"
      fill="{md.sys.color.secondary-container}"
      h={92}
      opacity={[{at: 2.35, value: 0}, {at: 2.583, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}"}]}
      radius={9999}
      scale={[{at: 2.35, value: 0.85}, {at: 2.787, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      w={580}
      x={1462.8}
      y={620}
    />
    <Text
      id="kt2"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      opacity={[{at: 2.433333, value: 0}, {at: 2.933333, value: 1, ease: "out(2)"}]}
      size={34}
      text="Checked on every video after"
      weight={600}
      x={1434.8}
      y={620}
    />
    <Rect
      id="kc"
      fill="{md.sys.color.primary}"
      h={48}
      radius={9999}
      scale={[{at: 2.7, value: 0}, {at: 3.3, value: 1, ease: "outBack(1.4)"}]}
      w={48}
      x={1700.8}
      y={620}
    />
    <Layer id="kk" x={1700.8} y={620}>
      <Path
        id="path"
        d="M12 25 L21 34 L37 15"
        stroke="{md.sys.color.on-primary}"
        strokeWidth={5}
        trimEnd={[{at: 2.8, value: 0}, {at: 3.05, value: 1, ease: "outQuad"}]}
        x={-24}
        y={-24}
      />
      <Draw id="kk-draw" in={[ref("path")]} />
      <Output id="kk-out" in={ref("kk-draw")} />
    </Layer>
  </Composition>
);
