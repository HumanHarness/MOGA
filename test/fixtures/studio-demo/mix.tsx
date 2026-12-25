export const meta = {"title":"混剪"};

export default (
  <Composition
    id="mix"
    background="{md.sys.color.surface}"
    duration={6}
    fps={30}
    height={1080}
    seed="classic-blue"
    timeline="tracks"
    variant="tonal-spot"
    width={1920}
  >
    <Track id="v1">
      <Audio id="music" duration={6} src="media/music.mp3" />
    </Track>
    <Track id="v2">
      <Video
        id="street"
        duration={4}
        h={1080}
        offset={0}
        speed={1}
        src="media/street.mp4"
        start={0}
        track="v2"
        w={1920}
        x={960}
        y={540}
      />
    </Track>
    <Track id="v3">
      <Image id="coffee" duration={4} h={1080} src="media/coffee.webp" start={1} w={1920} x={960} y={540} />
    </Track>
    <Track id="v4">
      <Text
        id="title"
        align="center"
        color="{md.sys.color.on-surface}"
        duration={3}
        size={140}
        start={0.5}
        text="夏日街头"
        weight={700}
        x={960}
        y={540}
      />
    </Track>
    <Track id="v5">
      <Rect id="band" duration={3} fill="{md.sys.color.primary}" h={160} start={0.5} w={1920} x={960} y={960} />
    </Track>
  </Composition>
);
