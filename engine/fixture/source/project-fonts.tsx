// A text in a font the project carries (fonts/fonts.css beside the sources), and one in a family it does not: the
// first draws in its own face natively and on the web; the second falls back to sans on both, never to a device's
// font of that name (docs/decisions/web.md section 8).
export default (
  <Composition id="project-fonts" width={480} height={160} fps={30} duration={1} background="#ffffff">
    <Text id="own" text="Carried along 123" x={240} y={50} size={40} color="#101820" font="Fixture Face" />
    <Text id="absent" text="Not carried 456" x={240} y={115} size={40} color="#101820" font="DejaVu Serif" />
  </Composition>
);
