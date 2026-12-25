import OutroClock from "./outro/clock.tsx";
import OutroClock2 from "./outro/clock-2.tsx";

export const meta = {"title":"片尾"};

export default (
  <Composition
    id="outro"
    background="{md.sys.color.surface}"
    duration={8}
    fps={30}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Group id="stamp-b">
      <Group id="fit">
        <OutroClock
          id="clock"
          duration={2}
          scale={0.5}
          time={[{at: 0, value: 0}, {at: 1.966667, value: 1.966667}]}
          x={480}
          y={270}
        />
      </Group>
    </Group>
    <Group id="stamp-c">
      <Group id="fit">
        <OutroClock2
          id="clock"
          duration={2}
          scale={0.5}
          start={4}
          time={[{at: 0, value: 0}, {at: 1.966667, value: 1.966667}]}
          x={480}
          y={270}
        />
      </Group>
    </Group>
  </Composition>
);
