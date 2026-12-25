export default (
  <Composition id="subs" duration={8} fps={30} height={1080} timeline="tracks" width={1920}>
    <Track id="main">
      <Rect
        id="ground"
        duration={8}
        fill="{md.sys.color.surface-container}"
        h={1080}
        start={0}
        w={1920}
        x={960}
        y={540}
      />
    </Track>
    <Track id="sub1">
      <Text
        id="line1"
        color="{md.sys.color.on-surface}"
        duration={2}
        size={64}
        start={0.5}
        text="第一句字幕"
        x={960}
        y={900}
      />
    </Track>
    <Track id="sub2">
      <Text
        id="line2"
        color="{md.sys.color.on-surface}"
        duration={2}
        size={64}
        start={2.5}
        text="第二句字幕"
        x={960}
        y={900}
      />
    </Track>
    <Track id="sub3">
      <Text
        id="line3"
        color="{md.sys.color.on-surface}"
        duration={2}
        size={64}
        start={4.5}
        text="第三句字幕"
        x={960}
        y={900}
      />
    </Track>
    <Track id="logo">
      <Ellipse id="mark" duration={8} fill="{md.sys.color.primary}" h={120} start={0} w={120} x={1760} y={160} />
    </Track>
  </Composition>
);
