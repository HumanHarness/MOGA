import CutClock from "./clock.tsx";

export default () => (
  <Group id="root">
    <CutClock id="clock" duration={2} time={[{at: 0, value: 1}, {at: 1.966667, value: 2.966667}]} />
  </Group>
);
