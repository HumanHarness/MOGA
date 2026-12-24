export const meta = {"title":"Reel: endcard"};

export default (
  <Composition
    id="el-reel-endcard"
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
      text="endcard"
      weight={600}
      x={92}
      y={38}
    />
    <Rect id="pic" fill="{md.sys.color.tertiary-container}" h={150} radius={16} w={660} x={390} y={315} />
    <Rect id="sun" fill="{md.sys.color.tertiary}" h={56} radius={9999} w={56} x={620} y={290} />
    <Rect
      id="hill"
      fill="{md.sys.color.on-tertiary-container}"
      h={60}
      opacity={0.5091}
      radius={9999}
      w={300}
      x={260}
      y={360}
    />
    <Rect
      id="h1"
      fill="{md.sys.color.on-surface}"
      h={26}
      radius={9999}
      w={[{at: 9.45, value: 360}, {at: 9.887, value: 280, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      x={[{at: 9.45, value: 240}, {at: 9.887, value: 200, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={[{at: 9.45, value: 118}, {at: 9.887, value: 137, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
    />
    <Rect
      id="h2"
      fill="{md.sys.color.on-surface}"
      h={26}
      opacity={[{at: 9.5, value: 1}, {at: 9.65, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      radius={9999}
      w={[{at: 0, value: 200}, {at: 9.45, value: 200}, {at: 9.466667, value: 185.05}, {at: 9.483333, value: 153.85}, {at: 9.5, value: 119.43}, {at: 9.516667, value: 88.09}, {at: 9.533333, value: 62.28}, {at: 9.55, value: 42.39}, {at: 9.566667, value: 27.8}, {at: 9.583333, value: 17.53}, {at: 9.6, value: 10.57}, {at: 9.616667, value: 6.0271}, {at: 9.633333, value: 3.1773}, {at: 9.65, value: 1.4691}, {at: 9.666667, value: 0.5027}, {at: 9.683333, value: 0}, {at: 9.95, value: 0}, {at: 10.233333, value: 0}, {at: 12.483333, value: 0}]}
      x={[{at: 9.45, value: 160}, {at: 9.767, value: 60, spring: "{md.sys.motion.spring.standard.spatial.default}"}]}
      y={156}
    />
    <Rect
      id="sub"
      fill="{md.sys.color.outline-variant}"
      h={18}
      radius={9999}
      w={0.01}
      x={60.01}
      y={[{at: 9.5, value: 156}, {at: 9.937, value: 137, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
    />
  </Composition>
);
