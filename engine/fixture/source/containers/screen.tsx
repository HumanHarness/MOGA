export default () => (
  <Group id="root">
    <Ellipse id="s1" fill="#c94f6d" h={220} w={220} x={-40} />
    <Layer id="s2" blend="screen" x={40}>
      <Ellipse id="s2-disc" fill="#3f8f6b" h={220} w={220} />
      <Draw id="draw" in={[ref('s2-disc')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Group>
);
