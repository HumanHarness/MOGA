// size.html: a page sized by --moga-width and --moga-height fills its element exactly (tests/outside_cef.rs)
export default (
  <Composition id="size" width={320} height={200} fps={30} duration={0.1} background="#000000">
    <Html id="size" x={160} y={90} w={320} h={180} src="size.html" />
  </Composition>
);
