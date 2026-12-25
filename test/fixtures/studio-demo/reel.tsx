import ReelClock from "./reel/clock.tsx";
import ReelClock2 from "./reel/clock-2.tsx";

export const meta = {"title":"样片"};

export default (
  <Composition
    id="reel"
    background="{md.sys.color.surface}"
    duration={8}
    fps={30}
    height={1080}
    seed="classic-blue"
    variant="tonal-spot"
    width={1920}
  >
    <Group id="shot-two">
      <Group id="fit">
        <ReelClock
          id="clock"
          duration={6}
          time={[{at: 0, value: 0}, {at: 4, value: 0}, {at: 5.966667, value: 1.966667}]}
        />
      </Group>
    </Group>
    <Group id="shot-one">
      <Group id="fit">
        <ReelClock2 id="clock" duration={2} time={[{at: 0, value: 0}, {at: 1.966667, value: 1.966667}]} />
      </Group>
    </Group>
  </Composition>
);
