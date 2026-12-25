export default () => (
  <Group id="root">
    <Layer id="lead-icon" scale={0.75} x={0} y={0}>
      <Path id="p0" d="M12 8V4H8" stroke="rgba(76, 81, 100, 1)" strokeWidth={2} />
      <Path id="p1" d="M6 8H18A2 2 0 0 1 20 10V18A2 2 0 0 1 18 20H6A2 2 0 0 1 4 18V10A2 2 0 0 1 6 8Z" stroke="rgba(76, 81, 100, 1)" strokeWidth={2} />
      <Path id="p2" d="M2 14h2" stroke="rgba(76, 81, 100, 1)" strokeWidth={2} />
      <Path id="p3" d="M20 14h2" stroke="rgba(76, 81, 100, 1)" strokeWidth={2} />
      <Path id="p4" d="M15 13v2" stroke="rgba(76, 81, 100, 1)" strokeWidth={2} />
      <Path id="p5" d="M9 13v2" stroke="rgba(76, 81, 100, 1)" strokeWidth={2} />
      <Draw id="lead-icon-draw" in={[ref('p0'), ref('p1'), ref('p2'), ref('p3'), ref('p4'), ref('p5')]} />
      <Output id="lead-icon-out" in={ref('lead-icon-draw')} />
    </Layer>
  </Group>
);
