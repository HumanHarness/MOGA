// Layers hold nodes; a node takes the nodes above it that its `in` names; nothing is drawn that a layer's Draw does not list; effects after Draw each take the picture before them, and Output names what it shows.
export default (
  <Composition id="layers" width={1280} height={720} fps={30} duration={3} background="#f8f6fc">
    <Layer id="badge" x={420} y={360} rotate={(t) => t * 20}>
      <Ellipse id="ring" w={220} h={220} />
      <Ellipse id="hole" w={150} h={150} />
      <Subtract id="donut" in={[ref('ring'), ref('hole')]} fill="#b0bff4" />
      <Rect id="bar" w={60} h={180} radius={30} fill="#2a3a6a" />
      <Star id="spark" points={5} radius={40} inner={0.5} fill="#f5a524" />
      <Draw id="badge-draw" in={[ref('donut'), ref('bar'), ref('spark')]} />
      <Output id="badge-out" in={ref('badge-draw')} />
    </Layer>
    <Layer
      id="title"
      x={860}
      y={360}
      opacity={[
        { at: 0, value: 0 },
        { at: 0.8, value: 1, ease: 'out' },
      ]}
    >
      <Rect id="plate" w={420} h={140} radius={28} fill="#6b4f8a" />
      <Text id="words" text="Layers and nodes" size={44} color="#ffffff" />
      <Draw id="title-draw" in={[ref('plate'), ref('words')]} />
      <Shadow id="title-shadow" in={ref('title-draw')} blur={16} y={10} color="#2a1a40" opacity={0.45} />
      <Glow id="title-glow" in={ref('title-shadow')} radius={(t) => 4 + t * 6} color="#f5a524" opacity={0.6} />
      <Output id="title-out" in={ref('title-glow')} />
    </Layer>
    <Layer id="dots" x={640} y={600}>
      <Ellipse id="dot" w={(t, i) => 14 + i * 4} h={(t, i) => 14 + i * 4} fill="#6b4f8a" />
      <Text id="label" text="a row, copied" size={20} color="#2a3a6a" />
      <Row id="line" gap={16} in={[ref('dot'), ref('label')]} />
      <Repeat id="copies" count={3} columns={3} gap={(t) => 220 + t * 20} in={ref('line')} />
      <Draw id="dots-draw" in={[ref('copies')]} />
      <Blur id="dots-soft" in={ref('dots-draw')} radius={(t) => max(0, 6 - t * 4)} />
      <Grade id="dots-warm" in={ref('dots-soft')} temperature={0.3} saturation={1.2} />
      <Output id="dots-out" in={ref('dots-warm')} />
    </Layer>
  </Composition>
);
