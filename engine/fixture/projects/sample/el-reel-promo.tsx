// Converted by engine/convert.ts from examples/sample, composition "el-reel-promo". Do not edit; edit the source and convert again.

export default (
  <Composition id="el-reel-promo" width={780} height={440} fps={60} duration={12.5} background="transparent" seed="classic-blue" variant="tonal-spot">
    <Rect id="bg" x={390} y={220} w={780} h={440} radius={32} fill="{md.sys.color.surface-container-high}"  />
    <Rect id="in" x={390} y={244} w={724} h={336} radius={20} fill="{md.sys.color.surface-container-lowest}"  />
    <Rect id="nm" x={92} y={38} w={128} h={40} radius={12} fill="{md.sys.color.secondary-container}"  />
    <Text id="nmt" text="promo" x={92} y={38} size={22} weight={600} color="{md.sys.color.on-secondary-container}" align="center" font="flex" />
    <Rect id="pan" x={178} y={244} w={300} h={336} radius={20} fill="{md.sys.color.secondary-container}"  />
    <Rect id="pill" x={178} y={244} rotate={-14} w={170} h={76} radius={9999} fill="{md.sys.color.primary}"  />
    <Rect id="h1" x={[{ at: 10.65, value: 530 }, { at: 11.087, value: 500, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} y={[{ at: 10.65, value: 175 }, { at: 11.087, value: 195, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} w={[{ at: 10.65, value: 300 }, { at: 11.087, value: 240, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} h={28} radius={9999} fill="{md.sys.color.on-surface}"  />
    <Rect id="h2" x={[{ at: 10.65, value: 455 }, { at: 10.967, value: 380, spring: "{md.sys.motion.spring.standard.spatial.default}" }]} y={215} opacity={[{ at: 10.7, value: 1 }, { at: 10.85, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}" }]} w={[{ at: 0, value: 150 }, { at: 10.65, value: 150 }, { at: 10.666667, value: 138.79 }, { at: 10.683333, value: 115.39 }, { at: 10.7, value: 89.57 }, { at: 10.716667, value: 66.07 }, { at: 10.733333, value: 46.71 }, { at: 10.75, value: 31.79 }, { at: 10.766667, value: 20.85 }, { at: 10.783333, value: 13.15 }, { at: 10.8, value: 7.927 }, { at: 10.816667, value: 4.5203 }, { at: 10.833333, value: 2.383 }, { at: 10.85, value: 1.1018 }, { at: 10.866667, value: 0.377 }, { at: 10.883333, value: 0 }, { at: 12.483333, value: 0 }]} h={28} radius={9999} fill="{md.sys.color.on-surface}"  />
    <Rect id="sub" x={480} y={[{ at: 10.7, value: 265 }, { at: 11.137, value: 245, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} w={200} h={18} radius={9999} fill="{md.sys.color.outline-variant}"  />
    <Rect id="btn" x={460} y={[{ at: 10.733333, value: 330 }, { at: 11.170333, value: 310, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} w={160} h={52} radius={9999} fill="{md.sys.color.primary}"  />
  </Composition>
);
