// A page whose picture is not there (missing-picture.html names ./gone.png): its export fails and names the file.
export default (
  <Composition id="missing-picture" width={320} height={180} fps={30} duration={1} background="#000000">
    <Html id="missing-picture" x={160} y={90} w={320} h={180} src="missing-picture.html" />
  </Composition>
);
