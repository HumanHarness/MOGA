export default () => (
  <Group id="root">
    <Ellipse id="m1" fill="#f5c26b" h={220} w={220} x={-40} />
    <Layer id="m2" blend="multiply" x={40}>
      <Ellipse id="m2-disc" fill="#b0bff4" h={220} w={220} />
      <Draw id="draw" in={[ref('m2-disc')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
