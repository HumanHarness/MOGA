// A page whose moga.onFrame throws from 0.5 s on (throws.html): its export fails and names the page.
export default (
  <Composition id="throws" width={320} height={180} fps={30} duration={1} background="#000000">
    <Html id="throws" x={160} y={90} w={320} h={180} src="throws.html" />
  </Composition>
);
