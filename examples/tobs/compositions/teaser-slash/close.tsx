export default () => (
  <Group id="root">
    <Layer id="close-icon" scale={0.75} x={0} y={0}>
      <Path id="p0" d="M18 6 6 18" stroke="rgba(76, 81, 100, 1)" strokeWidth={2} />
      <Path id="p1" d="m6 6 12 12" stroke="rgba(76, 81, 100, 1)" strokeWidth={2} />
      <Draw id="close-icon-draw" in={[ref('p0'), ref('p1')]} />
      <Output id="close-icon-out" in={ref('close-icon-draw')} />
    </Layer>
  </Group>
);
