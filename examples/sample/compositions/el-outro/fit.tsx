import ElOutroClock from "./clock.tsx";

export default () => (
  <Group id="root">
    <ElOutroClock
      id="clock"
      duration={7}
      opacity={[{at: 6.55, value: 1}, {at: 6.95, value: 0, ease: "inOutSine"}]}
      time={[{at: 0, value: 0}, {at: 6.983333, value: 6.983333}]}
    />
  </Group>
);
