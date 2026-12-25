export const meta = {"title":"街景"};

export default (
  <Composition
    id="street"
    background="{md.sys.color.surface}"
    duration={4}
    fps={30}
    height={1080}
    seed="classic-blue"
    timeline="tracks"
    variant="tonal-spot"
    width={1920}
  >
    <Track id="v1">
      <Video
        id="street"
        duration={3}
        h={1080}
        offset={0}
        speed={1}
        src="media/street.mp4"
        start={0}
        track="v1"
        w={1920}
        x={960}
        y={540}
      />
    </Track>
  </Composition>
);
