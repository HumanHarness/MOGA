import MogaPromoClock3 from "./clock-3.tsx";

export default () => (
  <Group id="root">
    <MogaPromoClock3
      id="clock"
      time={[{at: 0, value: 0}, {at: 11.3, value: 0}, {at: 18.6, value: 7.3}, {at: 94.3, value: 7.3}]}
    />
  </Group>
);
