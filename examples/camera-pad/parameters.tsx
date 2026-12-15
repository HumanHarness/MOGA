import Pulse from './pulse.tsx';

// prettier-ignore
export const meta = {"controls":[
  {"element":"pulse","type":"pad","channels":[{"attr":"spread","input":"x","by":160},{"attr":"radius","input":"y","by":-100}]},
  {"element":"meter/bar","type":"slider","channels":[{"attr":"w","input":"x","by":330},{"attr":"opacity","input":"x","by":0.45}]},
  {"element":"pulse","type":"slider","attr":"radius","min":20,"max":280,"step":1}
]};

export default (
  <Composition id="parameters" width={1280} height={720} fps={30} duration={30} background="#171631">
    <Pulse id="pulse" x={640} y={316} radius={128} spread={200} />
    <Layer id="meter" x={640} y={612}>
      <Rect id="bar" w={400} h={16} opacity={0.5} fill="#75ead2" />
      <Draw id="draw" in={[ref('bar')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
  </Composition>
);
