// Converted by engine/convert.ts from examples/sample, composition "el-reel-intro". Do not edit; edit the source and convert again.
import SoftBurst from "../../../library/m3e/soft-burst.tsx";

export default (
  <Composition id="el-reel-intro" width={780} height={440} fps={60} duration={12.5} background="transparent" seed="classic-blue" variant="tonal-spot">
    <Rect id="bg" x={390} y={220} w={780} h={440} radius={32} fill="{md.sys.color.surface-container-high}"  />
    <Rect id="in" x={390} y={244} w={724} h={336} radius={20} fill="{md.sys.color.surface-container-lowest}"  />
    <Rect id="nm" x={92} y={38} w={128} h={40} radius={12} fill="{md.sys.color.secondary-container}"  />
    <Text id="nmt" text="intro" x={92} y={38} size={22} weight={600} color="{md.sys.color.on-secondary-container}" align="center" font="flex" />
    <Group id="m" x={390} y={150}>
      <Morph id="shape" scale={0.9} fill="#4e5e8c">
        <SoftBurst id="from" />
        <SoftBurst id="to" />
      </Morph>
    </Group>
    <Rect id="h1" x={390} y={[{ at: 8.25, value: 225 }, { at: 8.687, value: 247, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} w={[{ at: 8.25, value: 420 }, { at: 8.687, value: 340, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} h={32} radius={9999} fill="{md.sys.color.on-surface}"  />
    <Rect id="h2" x={390} y={269} opacity={[{ at: 8.3, value: 1 }, { at: 8.45, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}" }]} w={[{ at: 0, value: 240 }, { at: 8.25, value: 240 }, { at: 8.266667, value: 222.06 }, { at: 8.283333, value: 184.63 }, { at: 8.3, value: 143.31 }, { at: 8.316667, value: 105.71 }, { at: 8.333333, value: 74.74 }, { at: 8.35, value: 50.87 }, { at: 8.366667, value: 33.36 }, { at: 8.383333, value: 21.03 }, { at: 8.4, value: 12.68 }, { at: 8.416667, value: 7.2325 }, { at: 8.433333, value: 3.8128 }, { at: 8.45, value: 1.7629 }, { at: 8.466667, value: 0.6032 }, { at: 8.483333, value: 0 }, { at: 12.483333, value: 0 }]} h={32} radius={9999} fill="{md.sys.color.on-surface}"  />
    <Rect id="sub" x={390} y={[{ at: 8.3, value: 325 }, { at: 8.737, value: 303, spring: "{md.sys.motion.spring.expressive.spatial.default}" }]} w={300} h={18} radius={9999} fill="{md.sys.color.outline-variant}"  />
  </Composition>
);
