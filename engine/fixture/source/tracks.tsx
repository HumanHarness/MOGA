// A track composition with a gap on its main track: two shots with 3 s between them, and a title on a track a ripple
// leaves alone (studio/test/timeline-gaps.test.tsx picks the gap and closes it). The first shot and the title have
// keyframes of their own (studio/test/timeline-track-keys.test.tsx opens them on their tracks).
export default (
  <Composition id="tracks" timeline="tracks" width={1920} height={1080} fps={30} duration={10} background="#f8f6fc">
    <Track id="main">
      <Rect
        id="shot-a"
        x={960}
        y={540}
        w={1920}
        h={1080}
        fill="#b0bff4"
        scale={[
          { at: 0, value: 1 },
          { at: 2, value: 1.2, ease: [0.2, 0, 0, 1] },
        ]}
        start={0}
        duration={3}
      />
      <Rect id="shot-b" x={960} y={540} w={1920} h={1080} fill="#f4c7b0" start={6} duration={3} />
    </Track>
    <Track id="titles" sync={false}>
      <Text
        id="title"
        text="Title"
        x={960}
        y={540}
        size={140}
        color="#1d1b20"
        opacity={[
          { at: 0, value: 0 },
          { at: 0.5, value: 1 },
        ]}
        start={1}
        duration={2}
      />
    </Track>
  </Composition>
);
