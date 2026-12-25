export const meta = {"title":"Reel: teaser"};

export default (
  <Composition
    id="el-reel-teaser"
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
      text="teaser"
      weight={600}
      x={92}
      y={38}
    />
    <Rect id="m" fill="{md.sys.color.primary-container}" h={130} radius={34} w={130} x={200} y={250} />
    <Rect
      id="h1"
      fill="{md.sys.color.on-surface}"
      h={30}
      radius={9999}
      w={[{at: 7, value: 330}, {at: 7.437, value: 260, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      x={[{at: 7, value: 465}, {at: 7.437, value: 430, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={[{at: 7, value: 200}, {at: 7.437, value: 221, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
    />
    <Rect
      id="h2"
      fill="{md.sys.color.on-surface}"
      h={30}
      opacity={[{at: 7.05, value: 1}, {at: 7.2, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      radius={9999}
      w={[{at: 0, value: 160}, {at: 7, value: 160}, {at: 7.016667, value: 148.04}, {at: 7.033333, value: 123.08}, {at: 7.05, value: 95.54}, {at: 7.066667, value: 70.47}, {at: 7.083333, value: 49.83}, {at: 7.1, value: 33.91}, {at: 7.116667, value: 22.24}, {at: 7.133333, value: 14.02}, {at: 7.15, value: 8.4555}, {at: 7.166667, value: 4.8217}, {at: 7.183333, value: 2.5418}, {at: 7.2, value: 1.1753}, {at: 7.216667, value: 0.4022}, {at: 7.233333, value: 0}, {at: 7.5, value: 0}, {at: 7.783333, value: 0}, {at: 12.483333, value: 0}]}
      x={[{at: 7, value: 380}, {at: 7.317, value: 300, spring: "{md.sys.motion.spring.standard.spatial.default}"}]}
      y={242}
    />
    <Rect
      id="sub"
      fill="{md.sys.color.outline-variant}"
      h={18}
      radius={9999}
      w={260}
      x={430}
      y={[{at: 7.05, value: 292}, {at: 7.487, value: 271, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
    />
  </Composition>
);
