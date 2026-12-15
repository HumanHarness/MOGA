import Pulse from './pulse.tsx';

// prettier-ignore
export const meta = {"controls":[
  {"title":"Pulse + meter","element":"pulse","type":"pad","channels":[
    {"attr":"radius","input":"x","to":[80,272],"map":{"power":2}},
    {"attr":"spread","input":"y","to":[70,330],"map":["reverse","smoothstep"]},
    {"element":"meter/bar","attr":"w","input":"x","to":[160,960],"map":["reverse",{"curve":[[0,0],[0.5,0.3],[1,1]]}]},
    {"element":"lamp","attr":"opacity","input":"x","to":[0.12,1],"map":{"threshold":0.68}}
  ]},
  {"title":"Balance","element":"meter/bar","type":"slider","channels":[
    {"attr":"opacity","input":"x","to":[0.1,0.9],"map":{"bezier":[0.42,0,0.58,1]}},
    {"element":"pulse","attr":"opacity","input":"x","to":[0.2,1],"map":"reverse"}
  ]}
]};

export default (
  <Composition id="linked" width={1280} height={720} fps={30} duration={30} background="#171631">
    <Pulse id="pulse" x={640} y={316} radius={128} spread={200} opacity={0.6} />
    <Layer id="meter" x={640} y={612}>
      <Rect id="bar" w={400} h={16} opacity={0.5} fill="#75ead2" />
      <Draw id="draw" in={[ref('bar')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Ellipse id="lamp" x={640} y={316} w={88} h={88} fill="#ffd783" opacity={0.12} />
  </Composition>
);
