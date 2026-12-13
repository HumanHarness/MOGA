// seek.html alone: a page with window.seek, for going back in time without a reload (tests/outside_cef.rs)
export default (
  <Composition id="seek" width={320} height={180} fps={30} duration={1}>
    <Html id="seek" x={160} y={90} w={320} h={180} src="seek.html" />
  </Composition>
);
