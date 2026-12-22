// A page whose style sheet is not there (missing-style.html names ./gone.css): its export fails and names the file.
export default (
  <Composition id="missing-style" width={320} height={180} fps={30} duration={1} background="#000000">
    <Html id="missing-style" x={160} y={90} w={320} h={180} src="missing-style.html" />
  </Composition>
);
