import Pulse from './pulse.tsx';

// prettier-ignore
export const meta = {
  "console":{"title":"Live set","controls":["motion","rhythm","light"]},
  "controls":[
    {"id":"motion","title":"Motion","type":"pad","element":"pulse","source":{"x":"mouse","y":"trackpad"},"channels":[
      {"attr":"radius","input":"x","by":90},
      {"attr":"spread","input":"y","by":150}
    ]},
    {"id":"rhythm","title":"Rhythm","type":"pad","element":"meter/bar","source":{"x":{"type":"audio","element":"music","gain":3},"y":{"type":"beat","bpm":120,"decay":0.32}},"channels":[
      {"attr":"w","input":"x","to":[160,960],"map":{"power":2}},
      {"element":"lamp","attr":"opacity","input":"y","to":[0.12,1],"map":{"threshold":0.68}}
    ]},
    {"id":"light","title":"Balance","type":"slider","element":"pulse","source":"wasd","channels":[
      {"attr":"opacity","input":"x","to":[0.2,1]},
      {"element":"meter/bar","attr":"opacity","input":"x","to":[0.1,0.9],"map":"reverse"}
    ]}
  ]
};

export default (
  <Composition id="console" width={1280} height={720} fps={30} duration={30} background="#171631">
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
