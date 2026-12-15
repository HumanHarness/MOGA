// prettier-ignore
export const meta = {"controls":[{"element":"rig","type":"orbit"},{"element":"badge/ring","attr":"w","type":"slider","min":80,"max":440,"step":2}]};

export default (
  <Composition id="dance" width={1280} height={720} fps={30} duration={12} background="#111429">
    <Camera id="rig" x={640} y={360} z={1200} lens={1200} focusDistance={1200} target={[640, 360, 0]} />
    <Ellipse id="light" x={410} y={210} w={960} h={960} z={-1400} fill="#242c58" />
    <Rect id="floor" x={640} y={780} w={2800} h={440} z={-400} fill="#343055" />
    <Layer id="badge" x={640} y={360} rotate={(t) => t * 90}>
      <Ellipse id="ring" w={270} h={180} fill="#99f5e1" />
      <Ellipse id="disc" w={125} h={125} fill="#13172b" />
      <Ellipse id="satellite" x={180} w={42} h={42} fill="#c1a8ff" />
      <Draw id="badge-draw" in={[ref('ring'), ref('disc'), ref('satellite')]} />
      <Output id="badge-out" in={ref('badge-draw')} />
    </Layer>
  </Composition>
);
