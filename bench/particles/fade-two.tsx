export default (
  <Composition id="r" width={1920} height={1080} fps={30} duration={4} background="#000">
    <Layer id="f" x={960} y={540}>
      <Emitter id="e" rate={100000} seed={7} angle={0} spread={360} speed={300} speedVariance={0.6} life={1} />
      <Solver id="s" in={ref('e')} turbulence={80} drag={0.3} />
      <Group id="p">
        <Rect id="a" w={4} h={4} fill="#ffcc66" />
        <Ellipse id="b" x={2} w={4} h={4} fill="#66ccff" />
      </Group>
      <Instances
        id="copies"
        in={ref('s')}
        of={ref('p')}
        opacityOverLife={[
          { at: 0, value: 1 },
          { at: 1, value: 0 },
        ]}
      />
      <Draw id="draw" in={[ref('copies')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Composition>
);
