import CutNest from "./cut/nest.tsx";

export const meta = {"title":"剪辑"};

export default (
  <Composition
    id="cut"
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
      <Rect id="shot-a" duration={3} fill="{md.sys.color.primary-container}" h={1080} w={1920} x={960} y={540} />
      <Rect
        id="shot-b"
        duration={3}
        fill="{md.sys.color.tertiary-container}"
        h={1080}
        start={3}
        w={1920}
        x={960}
        y={540}
      />
    </Track>
    <Track id="v2">
      <Text
        id="title"
        align="center"
        color="{md.sys.color.on-primary-container}"
        duration={2}
        size={140}
        start={0.5}
        text="标题"
        weight={700}
        x={960}
        y={540}
      />
    </Track>
    <Track id="v3">
      <CutNest id="nest" duration={2} start={3.5} x={960} y={540} />
    </Track>
  </Composition>
);
