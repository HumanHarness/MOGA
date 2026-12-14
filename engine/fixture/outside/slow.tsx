// slow.html alone: a page without seek that draws its first frame late after each reload (tests/outside_cef.rs)
export default (
  <Composition id="slow" width={320} height={180} fps={30} duration={0.5}>
    <Html id="slow" x={160} y={90} w={320} h={180} src="slow.html" />
  </Composition>
);
