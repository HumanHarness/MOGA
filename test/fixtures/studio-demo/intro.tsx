import IntroClock from "./intro/clock.tsx";
import IntroClock2 from "./intro/clock-2.tsx";

export const meta = {"title":"片头"};

export default (
  <Composition
    id="intro"
    background="{md.sys.color.surface}"
    duration={8}
    fps={30}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Group id="badge-a">
      <Group id="fit">
        <IntroClock
          id="clock"
          duration={2}
          scale={0.5}
          start={1}
          time={[{at: 0, value: 0}, {at: 1.966667, value: 1.966667}]}
          x={480}
          y={30}
        />
      </Group>
    </Group>
    <Group id="stamp-a">
      <Group id="fit">
        <IntroClock2
          id="clock"
          duration={2}
          scale={0.5}
          start={3}
          time={[{at: 0, value: 0}, {at: 1.966667, value: 1.966667}]}
          x={480}
          y={510}
        />
      </Group>
    </Group>
  </Composition>
);
