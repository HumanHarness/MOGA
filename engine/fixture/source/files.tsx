// What the files seam reads natively (engine/src/files.rs) and the web's host hands in (`file`): an SVG picture, drawn
// as shapes, and a grade's .cube table, over a picture. CI draws it natively and in the engine worker and compares.
export default (
  <Composition id="files" width={640} height={360} fps={30} duration={1} background="#f8f6fc">
    <Image id="picture" src="media/picture.png" x={180} y={180} w={300} h={300} fit="cover" radius={24} />
    <Image id="badge" src="media/badge.svg" x={470} y={180} w={200} h={200} />
    <Grade id="warm" lut="media/warm.cube" />
  </Composition>
);
