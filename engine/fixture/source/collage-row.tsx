export default (
  // A row of composite items (#1734): each letter a <Group> of a paper slip and a <Text>, tilted on its own. A <Row>
  // measures a group by what it draws, before its own turn, so each keeps its slot however it is tilted.
  <Composition id="collage-row" background="#efe6d8" duration={1} fps={30} height={360} width={960}>
    <Row id="ransom" gap={10} x={480} y={180}>
      <Layer id="g1" rotate={-6}>
        <Rect id="s1" fill="#101018" h={120} w={92} />
        <Text id="l1" color="#f5c26b" font="Fixture Face" size={96} text="C" />
        <Draw id="draw" in={[ref('s1'), ref('l1')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
      <Layer id="g2" rotate={4}>
        <Rect id="s2" fill="#d94f3d" h={110} w={84} />
        <Text id="l2" color="#fff" font="Fixture Face" size={88} text="O" />
        <Draw id="draw" in={[ref('s2'), ref('l2')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
      <Layer id="g3" rotate={-3}>
        <Rect id="s3" fill="#fff" h={124} w={70} />
        <Text id="l3" color="#101018" font="Fixture Face" size={100} text="L" />
        <Draw id="draw" in={[ref('s3'), ref('l3')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
      <Layer id="g4" rotate={7}>
        <Ellipse id="s4" fill="#2f6fd6" h={104} w={104} />
        <Text id="l4" color="#fff" font="Fixture Face" size={80} text="L" />
        <Draw id="draw" in={[ref('s4'), ref('l4')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
      <Layer id="g5" rotate={-8}>
        <Rect id="s5" fill="#f5c26b" h={100} w={96} />
        <Text id="l5" color="#101018" font="Fixture Face" size={92} text="A" />
        <Draw id="draw" in={[ref('s5'), ref('l5')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
      <Layer id="g6" rotate={3}>
        <Rect id="s6" fill="#101018" h={126} w={88} />
        <Text id="l6" color="#ff4fd8" font="Fixture Face" size={104} text="G" />
        <Draw id="draw" in={[ref('s6'), ref('l6')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
      <Layer id="g7" rotate={-4}>
        <Rect id="s7" fill="#fff" h={112} w={82} />
        <Text id="l7" color="#d94f3d" font="Fixture Face" size={90} text="E" />
        <Draw id="draw" in={[ref('s7'), ref('l7')]} />
        <Output id="out" in={ref('draw')} />
      </Layer>
    </Row>
  </Composition>
);
