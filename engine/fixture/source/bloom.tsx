// A filter drawn in steps (engine/library/shaders/bloom.tsx): light spills from a layer's bright parts, past its edges.
// The same three shapes without it above, and with it below, its radius growing.
import Bloom from '../../library/shaders/bloom.tsx';

export default (
  <Composition id="bloom" width={960} height={720} fps={30} duration={2} background="#0b0d18">
    <Layer id="plain" x={480} y={180}>
      <Rect id="plain-card" w={420} h={150} radius={30} fill="#27406e" />
      <Ellipse id="plain-sun" x={-130} w={84} h={84} fill="#ffd27a" />
      <Text id="plain-words" x={50} text="Bloom" size={72} color="#ffffff" />
      <Draw id="plain-draw" in={[ref('plain-card'), ref('plain-sun'), ref('plain-words')]} />
      <Output id="plain-out" in={ref('plain-draw')} />
    </Layer>
    <Layer id="lit" x={480} y={510}>
      <Rect id="lit-card" w={420} h={150} radius={30} fill="#27406e" />
      <Ellipse id="lit-sun" x={-130} w={84} h={84} fill="#ffd27a" />
      <Text id="lit-words" x={50} text="Bloom" size={72} color="#ffffff" />
      <Draw id="lit-draw" in={[ref('lit-card'), ref('lit-sun'), ref('lit-words')]} />
      <Bloom
        id="lit-bloom"
        in={ref('lit-draw')}
        intensity={1.4}
        radius={[
          { at: 0, value: 20 },
          { at: 2, value: 160 },
        ]}
      />
      <Output id="lit-out" in={ref('lit-bloom')} />
    </Layer>
  </Composition>
);
