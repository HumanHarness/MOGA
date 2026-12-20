// A composition for the wind controller: the Emitter's angle and speed are plain numbers, so both can be steered.
export default (
  <Composition id="snowfall" width={960} height={540} fps={30} duration={4} background="#101018">
    <Layer id="snow" x={480} y={270}>
      <Emitter id="gust" rate={60} seed={7} angle={0} spread={30} speed={300} life={2} />
      <Solver id="drift" in={ref('gust')} gravity={60} drag={0.4} />
      <Ellipse id="flake" w={12} h={12} fill="#f5a524" />
      <Instances id="flakes" in={ref('drift')} of={ref('flake')} shrink />
      <Draw id="snow-draw" in={[ref('flakes')]} />
      <Output id="snow-out" in={ref('snow-draw')} />
    </Layer>
  </Composition>
);
