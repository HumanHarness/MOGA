// webgl.html: a page that draws with WebGL is drawn with its picture, in software too (tests/outside_cef.rs, #1547)
export default (
  <Composition id="webgl" width={320} height={200} fps={30} duration={0.1} background="#000000">
    <Html id="webgl" x={160} y={90} w={320} h={180} src="webgl.html" />
  </Composition>
);
