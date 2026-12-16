// A text as a path (#1728–#1730): <Outline> turns a text's glyphs into one Path for the path nodes. A word sliced by a
// Subtract, written on stroke by stroke with <Trim>, and broken into dust by an <Emitter> born on its area, each
// particle coloured by where it was born; another word gathers from particles that come to rest on its edge.
export default (
  <Composition id="text-paths" width={1280} height={720} fps={30} duration={3} background="#101018">
    <Subtract id="sliced" fill="#f5c26b">
      <Outline id="slice-word">
        <Text id="slice-text" text="SLICED" x={340} y={130} size={140} weight={800} font="Fixture Face" />
      </Outline>
      <Rect id="slit" x={340} y={130} w={620} h={12} rotate={-6} />
    </Subtract>
    <Trim id="written" end={(t) => clamp(t / 2, 0, 1)} stroke="#ff4fd8" strokeWidth={3}>
      <Outline id="write-word">
        <Text id="write-text" text="written" x={940} y={130} size={140} font="Fixture Face" />
      </Outline>
    </Trim>
    <Layer id="dust">
      <Outline id="dust-word" fill="#7fd1ff" opacity={(t) => 1 - clamp(t, 0, 1)}>
        <Text id="dust-text" text="DUST" x={340} y={430} size={200} weight={800} font="Fixture Face" />
      </Outline>
      <Emitter id="dust-from" from={ref('dust-word')} on="area" rate={(t) => (t < 1 ? 3000 : 0)} seed={3} angle={-60} spread={90} speed={160} life={2} />
      <Solver id="dust-fall" in={ref('dust-from')} gravity={-80} drag={1.2} />
      <Ellipse id="mote" w={4} h={4} fill={(t, p) => hsl(180 + (p.x - 140) / 3, 0.8, 0.7)} />
      <Instances id="motes" in={ref('dust-fall')} of={ref('mote')} shrink />
      <Draw id="dust-draw" in={[ref('dust-word'), ref('motes')]} />
      <Output id="dust-out" in={ref('dust-draw')} />
    </Layer>
    <Layer id="gather">
      <Outline id="gather-word">
        <Text id="gather-text" text="GATHER" x={940} y={430} size={150} weight={800} font="Fixture Face" />
      </Outline>
      <Emitter id="gather-from" from={ref('gather-word')} on="edge" rate={2500} seed={5} speed={0} life={10} />
      <Ellipse
        id="speck"
        w={3}
        h={3}
        fill="#f5c26b"
        x={(t, p) => (rand(p.i) - 0.5) * 900 * (1 - clamp(t / 2.5, 0, 1))}
        y={(t, p) => (rand(p.i + 0.5) - 0.5) * 500 * (1 - clamp(t / 2.5, 0, 1))}
      />
      <Instances id="specks" in={ref('gather-from')} of={ref('speck')} />
      <Draw id="gather-draw" in={[ref('specks')]} />
      <Output id="gather-out" in={ref('gather-draw')} />
    </Layer>
  </Composition>
);
