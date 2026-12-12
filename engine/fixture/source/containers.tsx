// Containers: a group's own time range, blend modes, and a mask (its first child).
export default (
  <Composition id="containers" width={1280} height={720} fps={30} duration={4} background="#f8f6fc">
    <Rect id="band" x={640} y={360} w={1280} h={240} fill="#4d5d8f" />
    <Group id="multiply" x={260} y={360}>
      <Ellipse id="m1" x={-40} w={220} h={220} fill="#f5c26b" />
      <Group id="m2" x={40} blend="multiply">
        <Ellipse id="m2-disc" w={220} h={220} fill="#b0bff4" />
      </Group>
    </Group>
    <Group id="screen" x={640} y={360}>
      <Ellipse id="s1" x={-40} w={220} h={220} fill="#c94f6d" />
      <Group id="s2" x={40} blend="screen">
        <Ellipse id="s2-disc" w={220} h={220} fill="#3f8f6b" />
      </Group>
    </Group>
    <Group id="reveal" x={1020} y={360} mask="alpha">
      <Star id="hole" points={5} radius={130} inner={0.45} fill="#000" rotate={(t) => t * 45} />
      <Repeat id="stripes" count={9} columns={1} gap={30}>
        <Rect id="stripe" w={300} h={16} fill="#f5c26b" />
      </Repeat>
    </Group>
    <Group id="late" x={640} y={620} start={1} duration={2} speed={2}>
      <Text id="clock" text="shown from 1 s to 3 s" size={36} color="#1f2a4f" />
      <Rect id="bar" y={40} w={(t) => t * 100} h={10} fill="#1f2a4f" />
    </Group>
  </Composition>
);
