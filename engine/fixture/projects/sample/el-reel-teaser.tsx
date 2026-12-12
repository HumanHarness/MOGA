// Converted by engine/convert.ts from examples/sample, composition "el-reel-teaser". Do not edit; edit the source and convert again.

export default (
  <Composition id="el-reel-teaser" width={780} height={440} fps={60} duration={12.5} background="transparent" seed="classic-blue" variant="tonal-spot">
    <Rect id="bg" x={390} y={220} w={780} h={440} radius={32} fill="{md.sys.color.surface-container-high}"  />
    <Rect id="in" x={390} y={244} w={724} h={336} radius={20} fill="{md.sys.color.surface-container-lowest}"  />
    <Rect id="nm" x={92} y={38} w={128} h={40} radius={12} fill="{md.sys.color.secondary-container}"  />
    <Text id="nmt" text="teaser" x={92} y={38} size={22} weight={600} color="{md.sys.color.on-secondary-container}" align="center" font="flex" />
    <Rect id="m" x={200} y={250} w={130} h={130} radius={34} fill="{md.sys.color.primary-container}"  />
    <Rect id="h1" x={[{ at: 7, value: 465 }, { at: 7.437, value: 430, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} y={[{ at: 7, value: 200 }, { at: 7.437, value: 221, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} w={[{ at: 7, value: 330 }, { at: 7.437, value: 260, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} h={30} radius={9999} fill="{md.sys.color.on-surface}"  />
    <Rect id="h2" x={[{ at: 7, value: 380 }, { at: 7.317, value: 300, spring: "{md.sys.motion.spring.standard.spatial.default}" }]} y={242} opacity={[{ at: 7.05, value: 1 }, { at: 7.2, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}" }]} w={[{ at: 0, value: 160 }, { at: 7, value: 160 }, { at: 7.016667, value: 148.04 }, { at: 7.033333, value: 123.08 }, { at: 7.05, value: 95.54 }, { at: 7.066667, value: 70.47 }, { at: 7.083333, value: 49.83 }, { at: 7.1, value: 33.91 }, { at: 7.116667, value: 22.24 }, { at: 7.133333, value: 14.02 }, { at: 7.15, value: 8.4555 }, { at: 7.166667, value: 4.8217 }, { at: 7.183333, value: 2.5418 }, { at: 7.2, value: 1.1753 }, { at: 7.216667, value: 0.4022 }, { at: 7.233333, value: 0 }, { at: 12.483333, value: 0 }]} h={30} radius={9999} fill="{md.sys.color.on-surface}"  />
    <Rect id="sub" x={430} y={[{ at: 7.05, value: 292 }, { at: 7.487, value: 271, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} w={260} h={18} radius={9999} fill="{md.sys.color.outline-variant}"  />
  </Composition>
);
