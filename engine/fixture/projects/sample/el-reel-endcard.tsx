// Converted by engine/convert.ts from examples/sample, composition "el-reel-endcard". Do not edit; edit the source and convert again.

export default (
  <Composition id="el-reel-endcard" width={780} height={440} fps={60} duration={12.5} background="transparent" seed="classic-blue" variant="tonal-spot">
    <Rect id="bg" x={390} y={220} w={780} h={440} radius={32} fill="{md.sys.color.surface-container-high}"  />
    <Rect id="in" x={390} y={244} w={724} h={336} radius={20} fill="{md.sys.color.surface-container-lowest}"  />
    <Rect id="nm" x={92} y={38} w={128} h={40} radius={12} fill="{md.sys.color.secondary-container}"  />
    <Text id="nmt" text="endcard" x={92} y={38} size={22} weight={600} color="{md.sys.color.on-secondary-container}" align="center" font="flex" />
    <Rect id="pic" x={390} y={315} w={660} h={150} radius={16} fill="{md.sys.color.tertiary-container}"  />
    <Rect id="sun" x={620} y={290} w={56} h={56} radius={9999} fill="{md.sys.color.tertiary}"  />
    <Rect id="hill" x={260} y={360} opacity={0.35} w={300} h={60} radius={9999} fill="{md.sys.color.on-tertiary-container}"  />
    <Rect id="h1" x={[{ at: 9.45, value: 240 }, { at: 9.887, value: 200, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} y={[{ at: 9.45, value: 118 }, { at: 9.887, value: 137, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} w={[{ at: 9.45, value: 360 }, { at: 9.887, value: 280, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} h={26} radius={9999} fill="{md.sys.color.on-surface}"  />
    <Rect id="h2" x={[{ at: 9.45, value: 160 }, { at: 9.767, value: 60, spring: "{md.sys.motion.spring.standard.spatial.default}" }]} y={156} opacity={[{ at: 9.5, value: 1 }, { at: 9.65, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}" }]} w={[{ at: 0, value: 200 }, { at: 9.45, value: 200 }, { at: 9.466667, value: 185.05 }, { at: 9.483333, value: 153.85 }, { at: 9.5, value: 119.43 }, { at: 9.516667, value: 88.09 }, { at: 9.533333, value: 62.28 }, { at: 9.55, value: 42.39 }, { at: 9.566667, value: 27.8 }, { at: 9.583333, value: 17.53 }, { at: 9.6, value: 10.57 }, { at: 9.616667, value: 6.0271 }, { at: 9.633333, value: 3.1773 }, { at: 9.65, value: 1.4691 }, { at: 9.666667, value: 0.5027 }, { at: 9.683333, value: 0 }, { at: 12.483333, value: 0 }]} h={26} radius={9999} fill="{md.sys.color.on-surface}"  />
    <Rect id="sub" x={60.01} y={[{ at: 9.5, value: 156 }, { at: 9.937, value: 137, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} w={0.01} h={18} radius={9999} fill="{md.sys.color.outline-variant}"  />
  </Composition>
);
