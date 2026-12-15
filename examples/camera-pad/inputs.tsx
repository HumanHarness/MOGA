import Pulse from './pulse.tsx';

// prettier-ignore
export const meta = {"controls":[
  {"title":"Music + beat","source":{"x":{"type":"audio","element":"music","gain":3},"y":{"type":"beat","bpm":120,"decay":0.32}},"element":"pulse","type":"pad","channels":[
    {"attr":"radius","input":"x","to":[80,272],"map":{"power":2}},
    {"attr":"spread","input":"y","to":[70,330],"map":["reverse","smoothstep"]},
    {"element":"meter/bar","attr":"w","input":"x","to":[160,960],"map":["reverse",{"curve":[[0,0],[0.5,0.3],[1,1]]}]},
    {"element":"lamp","attr":"opacity","input":"y","to":[0.12,1],"map":{"threshold":0.68}}
  ]},
  {"title":"MIDI · CC 74","source":{"type":"midi","channel":1,"cc":74},"element":"meter/bar","type":"slider","channels":[
    {"attr":"opacity","input":"x","to":[0.1,0.9],"map":{"bezier":[0.42,0,0.58,1]}},
    {"element":"pulse","attr":"opacity","input":"x","to":[0.2,1],"map":"reverse"}
  ]},
  {"title":"Orbit · trackpad","element":"pulse","type":"pad","source":"trackpad","channels":[
    {"attr":"radius","input":"x","by":80},{"attr":"spread","input":"y","by":140}
  ]},
  {"title":"WASD + beat","element":"pulse","type":"pad","source":{"x":"wasd","y":{"type":"beat","bpm":120}},"channels":[
    {"attr":"spread","input":"x","to":[80,320]},{"element":"lamp","attr":"opacity","input":"y","to":[0,1]}
  ]},
  {"title":"Mouse","element":"pulse","type":"slider","source":"mouse","attr":"radius","min":30,"max":290,"step":1},
  {"title":"WASD","element":"pulse","type":"pad","source":"wasd","channels":[
    {"attr":"radius","input":"x","by":80},{"attr":"spread","input":"y","by":140}
  ]}
]};

export default (
  <Composition id="inputs" width={1280} height={720} fps={30} duration={30} background="#171631">
    <Pulse id="pulse" x={640} y={316} radius={128} spread={200} opacity={0.6} />
    <Layer id="meter" x={640} y={612}>
      <Rect id="bar" w={400} h={16} opacity={0.5} fill="#75ead2" />
      <Draw id="draw" in={[ref('bar')]} />
      <Output id="out" in={ref('draw')} />
    </Layer>
    <Ellipse id="lamp" x={640} y={316} w={88} h={88} fill="#ffd783" opacity={0.12} />
    <Audio id="music" src="media/beat.wav" />
  </Composition>
);
