import ElPanelTasteClock from "./clock.tsx";

export default () => (
  <Group id="fit">
    <ElPanelTasteClock id="clock" time={[{at: 0, value: 0}, {at: 12.483333, value: 12.483333}]} />
  </Group>
);
