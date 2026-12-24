// overflow.html: a page that grows past its element's right edge, then its bottom (tests/outside_cef.rs)
export default (
  <Composition id="overflow" width={320} height={180} fps={30} duration={0.3} background="#000000">
    <Html id="overflow" x={160} y={90} w={320} h={180} src="overflow.html" />
  </Composition>
);
