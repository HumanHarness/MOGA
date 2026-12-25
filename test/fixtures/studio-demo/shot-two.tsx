export const meta = {"title":"第二镜"};

export default (
  <Composition
    id="shot-two"
    background="{md.sys.color.surface-container}"
    duration={2}
    fps={30}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Rect id="two-box" fill="{md.sys.color.tertiary-container}" h={400} radius={48} w={900} x={960} y={540} />
    <Text
      id="two-text"
      align="center"
      color="{md.sys.color.on-primary-container}"
      size={120}
      text="第二镜"
      weight={700}
      x={960}
      y={540}
    />
  </Composition>
);
