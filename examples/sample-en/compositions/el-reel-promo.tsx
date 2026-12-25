export const meta = {"title":"Reel: promo"};

export default (
  <Composition
    id="el-reel-promo"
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
      text="promo"
      weight={600}
      x={92}
      y={38}
    />
    <Rect id="pan" fill="{md.sys.color.secondary-container}" h={336} radius={20} w={300} x={178} y={244} />
    <Rect id="pill" fill="{md.sys.color.primary}" h={76} radius={9999} rotate={-14} w={170} x={178} y={244} />
    <Rect
      id="h1"
      fill="{md.sys.color.on-surface}"
      h={28}
      radius={9999}
      w={[{at: 10.65, value: 300}, {at: 11.087, value: 240, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      x={[{at: 10.65, value: 530}, {at: 11.087, value: 500, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
      y={[{at: 10.65, value: 175}, {at: 11.087, value: 195, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
    />
    <Rect
      id="h2"
      fill="{md.sys.color.on-surface}"
      h={28}
      opacity={[{at: 10.7, value: 1}, {at: 10.85, value: 0, spring: "{md.sys.motion.spring.standard.effects.fast}"}]}
      radius={9999}
      w={[{at: 0, value: 150}, {at: 10.65, value: 150}, {at: 10.666667, value: 138.79}, {at: 10.683333, value: 115.39}, {at: 10.7, value: 89.57}, {at: 10.716667, value: 66.07}, {at: 10.733333, value: 46.71}, {at: 10.75, value: 31.79}, {at: 10.766667, value: 20.85}, {at: 10.783333, value: 13.15}, {at: 10.8, value: 7.927}, {at: 10.816667, value: 4.5203}, {at: 10.833333, value: 2.383}, {at: 10.85, value: 1.1018}, {at: 10.866667, value: 0.377}, {at: 10.883333, value: 0}, {at: 11.15, value: 0}, {at: 11.433333, value: 0}, {at: 12.483333, value: 0}]}
      x={[{at: 10.65, value: 455}, {at: 10.967, value: 380, spring: "{md.sys.motion.spring.standard.spatial.default}"}]}
      y={215}
    />
    <Rect
      id="sub"
      fill="{md.sys.color.outline-variant}"
      h={18}
      radius={9999}
      w={200}
      x={480}
      y={[{at: 10.7, value: 265}, {at: 11.137, value: 245, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
    />
    <Rect
      id="btn"
      fill="{md.sys.color.primary}"
      h={52}
      radius={9999}
      w={160}
      x={460}
      y={[{at: 10.733333, value: 330}, {at: 11.170333, value: 310, spring: "{md.sys.motion.spring.expressive.spatial.default}"}]}
    />
  </Composition>
);
