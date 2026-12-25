export default (
  <Composition id="type" duration={4} fps={30} height={1080} width={1920}>
    <Rect id="ground" fill="{md.sys.color.surface}" h={1080} w={1920} x={960} y={540} />
    <Text
      id="title"
      color="{md.sys.color.on-surface}"
      size={140}
      split="auto"
      stagger={0.06}
      text="让每个字依次出现"
      unitOpacity={[{at: 0.3, value: 0}, {at: 0.6, value: 1}]}
      unitY={[{at: 0.3, value: 60}, {at: 0.8, value: 0, ease: 'out(3)'}]}
      x={960}
      y={480}
    />
    <Text id="kicker" color="{md.sys.color.primary}" size={56} text="Text animators" x={960} y={680} />
  </Composition>
);
