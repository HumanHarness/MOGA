// A row of composite items (#1734): each letter a <Group> of a paper slip and a <Text>, tilted on its own. A <Row>
// measures a group by what it draws, before its own turn, so each keeps its slot however it is tilted.
export default (
  <Composition id="collage-row" width={960} height={360} fps={30} duration={1} background="#efe6d8">
    <Row id="ransom" x={480} y={180} gap={10}>
      <Group id="g1" rotate={-6}>
        <Rect id="s1" w={92} h={120} fill="#101018" />
        <Text id="l1" text="C" size={96} color="#f5c26b" font="Fixture Face" />
      </Group>
      <Group id="g2" rotate={4}>
        <Rect id="s2" w={84} h={110} fill="#d94f3d" />
        <Text id="l2" text="O" size={88} color="#fff" font="Fixture Face" />
      </Group>
      <Group id="g3" rotate={-3}>
        <Rect id="s3" w={70} h={124} fill="#fff" />
        <Text id="l3" text="L" size={100} color="#101018" font="Fixture Face" />
      </Group>
      <Group id="g4" rotate={7}>
        <Ellipse id="s4" w={104} h={104} fill="#2f6fd6" />
        <Text id="l4" text="L" size={80} color="#fff" font="Fixture Face" />
      </Group>
      <Group id="g5" rotate={-8}>
        <Rect id="s5" w={96} h={100} fill="#f5c26b" />
        <Text id="l5" text="A" size={92} color="#101018" font="Fixture Face" />
      </Group>
      <Group id="g6" rotate={3}>
        <Rect id="s6" w={88} h={126} fill="#101018" />
        <Text id="l6" text="G" size={104} color="#ff4fd8" font="Fixture Face" />
      </Group>
      <Group id="g7" rotate={-4}>
        <Rect id="s7" w={82} h={112} fill="#fff" />
        <Text id="l7" text="E" size={90} color="#d94f3d" font="Fixture Face" />
      </Group>
    </Row>
  </Composition>
);
