export const meta = {"title":"Title card"};

// The film the guided tour runs on (studio/features/guides.ts): one click picks its title.
export default (
  <Composition
    id="title-card"
    background="{md.sys.color.surface}"
    duration={4}
    fps={60}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Text
      id="title"
      align="center"
      color="{md.sys.color.on-surface}"
      font="flex"
      size={110}
      split="chars"
      stagger={0.025}
      text="The agent does it"
      unitOpacity={[{at: 0.2, value: 0}, {at: 0.6, value: 1, ease: "out(3)"}]}
      unitY={[{at: 0.2, value: 24}, {at: 0.6, value: 0, ease: "out(3)"}]}
      w={1400}
      weight={700}
      x={960}
      y={490}
    />
    <Text
      id="sub"
      align="center"
      color="{md.sys.color.on-surface-variant}"
      font="flex"
      opacity={[{at: 0.8, value: 0}, {at: 1.3, value: 1, ease: "out(3)"}]}
      size={44}
      text="Say it once, it makes the change"
      w={1400}
      weight={500}
      x={960}
      y={612}
    />
  </Composition>
);
