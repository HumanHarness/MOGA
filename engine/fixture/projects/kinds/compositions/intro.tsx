export default (
  <Composition id="intro" width={1280} height={720} fps={30} duration={3}>
    <Ellipse id="planet" x={640} y={360} w={260} h={260} fill="#6b4f8a" scale={[{ at: 0, value: 0.6 }, { at: 1, value: 1 }]} />
    <Text id="name" text="ORBIT" x={640} y={600} size={72} color="#1d1b20" />
  </Composition>
);
