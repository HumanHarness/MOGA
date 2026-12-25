export const meta = {"title":"徽章"};

export default (
  <Composition
    id="badge"
    background="{md.sys.color.surface-container}"
    duration={2}
    fps={30}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Rect id="badge-box" fill="{md.sys.color.primary-container}" h={400} radius={48} w={900} x={960} y={540} />
    <Text
      id="badge-text"
      align="center"
      color="{md.sys.color.on-primary-container}"
      size={120}
      text="徽章"
      weight={700}
      x={960}
      y={540}
    />
  </Composition>
);
