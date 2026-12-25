import MogaPromoClock12 from "./clock-12.tsx";

export default () => (
  <Group id="root">
    <MogaPromoClock12
      id="clock"
      time={[{at: 0, value: 0}, {at: 60.816667, value: 0}, {at: 60.833333, value: 0.000034}, {at: 65.733333, value: 4.983333}, {at: 94.3, value: 4.983333}]}
    />
  </Group>
);
