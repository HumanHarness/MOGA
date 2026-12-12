// Paths are values: combined with boolean operations, grown or shrunk by an offset, then drawn.
export default (
  <Composition id="paths" width={1280} height={720} fps={30} duration={4} background="#f8f6fc">
    <Union id="cloud" x={260} y={260} fill="#b0bff4" stroke="#4d5d8f" strokeWidth={4}>
      <Ellipse id="c1" x={-60} w={140} h={140} />
      <Ellipse id="c2" x={20} y={-30} w={170} h={170} />
      <Ellipse id="c3" x={90} y={10} w={120} h={120} />
      <Rect id="c4" x={15} y={40} w={250} h={70} radius={35} />
    </Union>
    <Subtract id="ring" x={640} y={260} fill="#6b4f8a">
      <Ellipse id="outer" w={240} h={240} />
      <Star id="cut" points={6} radius={(t) => 60 + 30 * sin(t * 2)} inner={0.55} rotate={(t) => t * 40} />
    </Subtract>
    <Intersect id="lens" x={1020} y={260} fill="#f5c26b">
      <Ellipse id="l1" x={-50} w={220} h={220} />
      <Ellipse id="l2" x={50} w={220} h={220} />
    </Intersect>
    <Xor id="checker" x={260} y={540} fill="#3f8f6b">
      <Rect id="x1" w={200} h={120} />
      <Ellipse id="x2" w={140} h={200} />
    </Xor>
    <Star id="halo" x={640} y={540} points={5} radius={70} inner={0.45} stroke="#c94f6d" strokeWidth={4} offset={(t) => 10 + 8 * sin(t * 3)} />
    <Star id="core" x={640} y={540} points={5} radius={70} inner={0.45} fill="#c94f6d" />
    <Rect id="inset" x={1020} y={540} w={260} h={160} radius={24} fill="#4d5d8f" offset={-20} />
  </Composition>
);
