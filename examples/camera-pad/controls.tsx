// prettier-ignore
export const meta = {
  "controls":[
    {"id":"wind","title":"Wind","element":"wind","attr":"value","scope":"composition","type":"slider","min":0,"max":1,"step":0.01},
    {"id":"size","title":"Size","element":"size","attr":"value","scope":{"layer":"badge"},"type":"slider","min":0,"max":1,"step":0.01}
  ]
};

export default (
  <Composition id="controls" width={960} height={540} fps={30} duration={4} background="#171631">
    <Null id="wind" value={0.5} />
    <Null id="size" value={0.25} />
    <Layer id="badge" x={280} y={270}>
      <Ellipse id="ring" w={(t) => 80 + 240 * prop('wind', 'value')} h={(t) => 80 + 240 * prop('size', 'value')} fill="#99f5e1" />
      <Draw id="badge-draw" in={[ref('ring')]} />
      <Output id="badge-out" in={ref('badge-draw')} />
    </Layer>
    <Layer id="meter" x={690} y={270}>
      <Rect id="bar" w={96} h={(t) => 40 + 240 * (1 - prop('wind', 'value'))} fill="#c1a8ff" />
      <Draw id="meter-draw" in={[ref('bar')]} />
      <Output id="meter-out" in={ref('meter-draw')} />
    </Layer>
  </Composition>
);
