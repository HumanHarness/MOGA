export const meta = {"title":"第一镜"};

export default (
  <Composition
    id="shot-one"
    background="{md.sys.color.surface-container}"
    duration={2}
    fps={30}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Rect id="one-box" fill="{md.sys.color.primary-container}" h={400} radius={48} w={900} x={960} y={540} />
    <Text
      id="one-text"
      align="center"
      color="{md.sys.color.on-primary-container}"
      size={120}
      text="第一镜"
      weight={700}
      x={960}
      y={540}
    />
  </Composition>
);
