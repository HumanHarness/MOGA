// A page that is not exact (unexact.html), for moga-gpu --unexact; and one whose moga.onFrame throws (throws.html).
export default (
  <Composition id="unexact" width={320} height={180} fps={30} duration={0.5} background="#000000">
    <Html id="counts" x={160} y={90} w={320} h={180} src="unexact.html" />
  </Composition>
);
