// params.html four times over at one time, each with its own colour, size and words: one browser draws them all
// (tests/outside_cef.rs)
export default (
  <Composition id="cards" width={640} height={360} fps={30} duration={0.5} background="#000000">
    <Html id="a" x={160} y={90} w={320} h={180} src="params.html" param:color="#ff0000" param:size={40} param:label="A" />
    <Html id="b" x={480} y={90} w={320} h={180} src="params.html" param:color="#00ff00" param:size={80} param:label="B" />
    <Html id="c" x={160} y={270} w={320} h={180} src="params.html" param:color="#0000ff" param:size={120} param:label="C" />
    <Html id="d" x={480} y={270} w={320} h={180} src="params.html" param:color="#ffff00" param:size={160} param:label="D" />
  </Composition>
);
