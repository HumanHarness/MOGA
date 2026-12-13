// Particles: an <Emitter> sends points out, a <Solver> pulls them down and slows them, and <Instances> draws a node at each living one (each copy reads its particle's index as `i`). Worked out exactly for any time: a frame still depends only on t.
export default (
  <Composition id="particles" width={960} height={540} fps={30} duration={4} background="#101018">
    <Layer id="fountain" x={480} y={460}>
      <Emitter id="spout" rate={60} seed={7} angle={-90} spread={40} speed={520} life={2.4} />
      <Solver id="fall" in={ref('spout')} gravity={420} drag={0.6} />
      <Ellipse id="drop" w={(t, i) => 6 + rand(i) * 10} h={(t, i) => 6 + rand(i) * 10} fill="#f5a524" />
      <Instances id="drops" in={ref('fall')} of={ref('drop')} shrink />
      <Rect id="basin" w={240} h={24} radius={12} fill="#6b4f8a" />
      <Draw id="fountain-draw" in={[ref('drops'), ref('basin')]} />
      <Output id="fountain-out" in={ref('fountain-draw')} />
    </Layer>
  </Composition>
);
