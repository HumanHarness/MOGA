export default () => (
  <Group id="root">
    <Rect id="face" fill="rgba(221, 225, 249, 1)" h={40} radius={12} w={40} />
    <Layer id="icon" scale={0.8333}>
      <Path
        id="p0"
        d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z"
        stroke="rgba(76, 81, 100, 1)"
        strokeWidth={2}
        x={-12}
        y={-12}
      />
      <Path id="p1" d="M7 10v12" stroke="rgba(76, 81, 100, 1)" strokeWidth={2} x={-12} y={-12} />
      <Draw id="icon-draw" in={[ref("p0"), ref("p1")]} />
      <Output id="icon-out" in={ref("icon-draw")} />
    </Layer>
  </Group>
);
