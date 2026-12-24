import MogaPromoClock10 from "./clock-10.tsx";

export default () => (
  <Group id="root">
    <MogaPromoClock10
      id="clock"
      time={[{at: 0, value: 0}, {at: 52.6, value: 0}, {at: 55.55, value: 3.9766}, {at: 55.566667, value: 3.983333}, {at: 94.3, value: 3.983333}]}
    />
  </Group>
);
