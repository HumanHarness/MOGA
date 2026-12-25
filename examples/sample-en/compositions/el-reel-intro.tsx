import SoftBurst from "@moga/m3e/soft-burst.tsx";

export const meta = {"title":"Reel: intro"};

export default (
  <Composition
    id="el-reel-intro"
    background="transparent"
    duration={12.5}
    fps={60}
    height={440}
    seed="classic-blue"
    variant="tonal-spot"
    width={780}
  >
    <Rect id="bg" fill="{md.sys.color.surface-container-high}" h={440} radius={32} w={780} x={390} y={220} />
    <Rect id="in" fill="{md.sys.color.surface-container-lowest}" h={336} radius={20} w={724} x={390} y={244} />
    <Rect id="nm" fill="{md.sys.color.secondary-container}" h={40} radius={12} w={128} x={92} y={38} />
    <Text
      id="nmt"
      align="center"
      color="{md.sys.color.on-secondary-container}"
      font="flex"
      size={22}
      text="intro"
      weight={600}
      x={92}
      y={38}
    />
    <Group id="m">
      <Morph id="shape" fill="#4e5e8c" scale={0.9} x={390} y={150}>
        <SoftBurst id="from" />
        <SoftBurst id="to" />
      </Morph>
    </Group>
    <Rect
      id="h1"
      fill="{md.sys.color.on-surface}"
      h={32}
      radius={9999}
      w={[{at: 8.25, value: 420}, {at: 8.687, value: 340, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      x={390}
      y={[{at: 8.25, value: 225}, {at: 8.687, value: 247, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
    />
    <Rect
      id="h2"
      fill="{md.sys.color.on-surface}"
      h={32}
      opacity={[{at: 8.3, value: 1}, {at: 8.45, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      radius={9999}
      w={[{at: 0, value: 240}, {at: 8.25, value: 240}, {at: 8.266667, value: 222.06}, {at: 8.283333, value: 184.63}, {at: 8.3, value: 143.31}, {at: 8.316667, value: 105.71}, {at: 8.333333, value: 74.74}, {at: 8.35, value: 50.87}, {at: 8.366667, value: 33.36}, {at: 8.383333, value: 21.03}, {at: 8.4, value: 12.68}, {at: 8.416667, value: 7.2325}, {at: 8.433333, value: 3.8128}, {at: 8.45, value: 1.7629}, {at: 8.466667, value: 0.6032}, {at: 8.483333, value: 0}, {at: 8.75, value: 0}, {at: 9.033333, value: 0}, {at: 12.483333, value: 0}]}
      x={390}
      y={269}
    />
    <Rect
      id="sub"
      fill="{md.sys.color.outline-variant}"
      h={18}
      radius={9999}
      w={300}
      x={390}
      y={[{at: 8.3, value: 325}, {at: 8.737, value: 303, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
    />
  </Composition>
);
