export const meta = {"title":"配音"};

export default (
  <Composition
    id="voice"
    background="{md.sys.color.surface}"
    duration={6}
    fps={30}
    height={1080}
    seed="classic-blue"
    timeline="tracks"
    variant="tonal-spot"
    width={1920}
  >
    <Track id="a1">
      <Audio id="music" duration={6} src="media/music.mp3" volume={0.6} />
    </Track>
    <Track id="v1">
      <Video
        id="talk"
        h={1080}
        offset={0}
        speed={1}
        src="media/talk.mp4"
        start={0}
        track="v1"
        w={1920}
        x={960}
        y={540}
      />
    </Track>
  </Composition>
);
