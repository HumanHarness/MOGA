// Converted by engine/convert.ts from examples/sample, composition "el-type-lint". Do not edit; edit the source and convert again.

export default (
  <Composition id="el-type-lint" width={1920} height={1080} fps={60} duration={5} background="transparent" seed="classic-blue" variant="tonal-spot">
    <Text id="h" text="把感觉，变成能检查的规则。" x={960} y={400} size={92} weight={700} color="{md.sys.color.on-surface}" align="center" font="flex" split="chars" stagger={0.03} unitOpacity={[{ at: 0.2, value: 0 }, { at: 1.125, value: 1, spring: { stiffness: 100, damping: 1 } }]} unitY={[{ at: 0.2, value: 14 }, { at: 1.125, value: 0, spring: { stiffness: 100, damping: 1 } }]} unitBlur={[{ at: 0.2, value: 10 }, { at: 1.125, value: 0, spring: { stiffness: 100, damping: 1 } }]} />
    <Group id="k0@clip" mask="alpha">
      <Rect id="box" x={[{ at: 0, value: -99999 }, { at: 2, value: -99999 }, { at: 2.016667, value: 0 }, { at: 4.983333, value: 0 }]} y={[{ at: 0, value: -99999 }, { at: 2, value: -99999 }, { at: 2.016667, value: 0 }, { at: 4.983333, value: 0 }]} w={[{ at: 0, value: 0.01 }, { at: 2, value: 0 }, { at: 2.016667, value: 100000 }, { at: 4.983333, value: 100000 }]} h={[{ at: 0, value: 0.01 }, { at: 2, value: 0 }, { at: 2.016667, value: 100000 }, { at: 4.983333, value: 100000 }]} fill="#fff" />
      <Rect id="k0" x={390.2} y={620} scale={[{ at: 0, value: 0.85 }, { at: 1.15, value: 0.85 }, { at: 1.166667, value: 0.8566 }, { at: 1.183333, value: 0.8723 }, { at: 1.216667, value: 0.9126 }, { at: 1.233333, value: 0.9319 }, { at: 1.25, value: 0.949 }, { at: 1.266667, value: 0.9633 }, { at: 1.283333, value: 0.9748 }, { at: 1.3, value: 0.9837 }, { at: 1.316667, value: 0.9903 }, { at: 1.333333, value: 0.995 }, { at: 1.35, value: 0.9983 }, { at: 1.366667, value: 1.0003 }, { at: 1.4, value: 1.0021 }, { at: 1.65, value: 1 }, { at: 3.2, value: 1 }, { at: 3.216667, value: 0.9933 }, { at: 3.25, value: 0.9703 }, { at: 3.266667, value: 0.9621 }, { at: 3.283333, value: 0.9567 }, { at: 3.3, value: 0.9597 }, { at: 3.333333, value: 0.9799 }, { at: 3.35, value: 0.9879 }, { at: 3.366667, value: 0.9933 }, { at: 3.383333, value: 0.9965 }, { at: 3.4, value: 0.9984 }, { at: 3.433333, value: 0.9998 }, { at: 4.983333, value: 1 }]} opacity={[{ at: 1.15, value: 0 }, { at: 1.383, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}" }]} w={268} h={92} radius={9999} fill="{md.sys.color.error-container}"  />
    </Group>
    <Text id="kt0" text="一句「不好」" x={390.2} y={620} opacity={[{ at: 2.066667, value: 0 }, { at: 2.566667, value: 1, ease: "out(2)" }]} size={34} weight={600} color="{md.sys.color.on-error-container}" align="center" font="flex" />
    <Rect id="ln0" x={568.2} y={620} w={[{ at: 1.5, value: 0 }, { at: 1.862, value: 60, spring: "{md.sys.motion.spring.expressive.spatial.fast}" }]} h={4} radius={2} fill="{md.sys.color.outline}"  />
    <Group id="ar0" x={604.2} y={620} opacity={[{ at: 1.65, value: 0 }, { at: 2.15, value: 1, ease: "out(2)" }]}>
      <Path id="path" x={-10} y={-12} d="M4 3 L16 12 L4 21" stroke="{md.sys.color.outline}" strokeWidth={4}  />
    </Group>
    <Rect id="k1" x={881} y={620} scale={[{ at: 1.75, value: 0.85 }, { at: 2.187, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} opacity={[{ at: 1.75, value: 0 }, { at: 1.983, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}" }]} w={513.6} h={92} radius={9999} fill="{md.sys.color.primary-container}"  />
    <Text id="kt1" text="enter.overshoot ≤ 0.055" x={881} y={620} opacity={[{ at: 1.833333, value: 0 }, { at: 2.333333, value: 1, ease: "out(2)" }]} size={32} weight={600} color="{md.sys.color.on-primary-container}" align="center" font="mono" />
    <Rect id="ln1" x={1181.8} y={620} w={[{ at: 2.1, value: 0 }, { at: 2.462, value: 60, spring: "{md.sys.motion.spring.expressive.spatial.fast}" }]} h={4} radius={2} fill="{md.sys.color.outline}"  />
    <Group id="ar1" x={1217.8} y={620} opacity={[{ at: 2.25, value: 0 }, { at: 2.75, value: 1, ease: "out(2)" }]}>
      <Path id="path" x={-10} y={-12} d="M4 3 L16 12 L4 21" stroke="{md.sys.color.outline}" strokeWidth={4}  />
    </Group>
    <Rect id="k2" x={1450.8} y={620} scale={[{ at: 2.35, value: 0.85 }, { at: 2.787, value: 1, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} opacity={[{ at: 2.35, value: 0 }, { at: 2.583, value: 1, spring: "{md.sys.motion.spring.expressive.effects.default}" }]} w={426} h={92} radius={9999} fill="{md.sys.color.secondary-container}"  />
    <Text id="kt2" text="之后每条视频都检查" x={1422.8} y={620} opacity={[{ at: 2.433333, value: 0 }, { at: 2.933333, value: 1, ease: "out(2)" }]} size={34} weight={600} color="{md.sys.color.on-secondary-container}" align="center" font="flex" />
    <Rect id="kc" x={1611.8} y={620} scale={[{ at: 2.7, value: 0 }, { at: 3.3, value: 1, ease: "outBack(1.4)" }]} w={48} h={48} radius={9999} fill="{md.sys.color.primary}"  />
    <Group id="kk" x={1611.8} y={620}>
      <Path id="path" x={-24} y={-24} d="M12 25 L21 34 L37 15" stroke="{md.sys.color.on-primary}" strokeWidth={5} trimEnd={[{ at: 2.8, value: 0 }, { at: 3.05, value: 1, ease: "outQuad" }]} />
    </Group>
  </Composition>
);
