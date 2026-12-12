// Blur is a layer operation: any element is drawn soft by its own `blur` (σ px, as CSS `filter: blur()`), and a
// camera with an aperture softens each element by how far its depth is from the focus.
export default (
  <Composition id="blur" width={1280} height={720} fps={30} duration={2} background="#f6f3ff">
    <Rect id="sharp" x={240} y={200} w={220} h={220} radius={32} fill="#6750a4" />
    <Rect id="soft" x={640} y={200} w={220} h={220} radius={32} fill="#6750a4" blur={(t) => t * 20} />
    <Text id="word" x={1040} y={200} size={72} weight={700} color="#1d1b20" blur={6} text="模糊 blur" />
    <Group id="depth">
      <Camera id="camera" x={640} y={-160} lens={1600} aperture={30} focusDistance={(t) => 2000 - t * 400} />
      <Ellipse id="near" x={340} y={0} z={300} w={180} h={180} fill="#e8453c" />
      <Ellipse id="mid" x={640} y={0} z={0} w={180} h={180} fill="#f4a31b" />
      <Ellipse id="far" x={940} y={0} z={-1200} w={180} h={180} fill="#3c7be8" />
    </Group>
  </Composition>
);
