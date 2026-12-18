// prettier-ignore
export const meta = {
  "controls":[
    {"id":"height","title":"Jump height","element":"height","attr":"value","scope":"composition","type":"slider","min":0,"max":300,"step":1}
  ]
};

// The letter J jumps from 0.5 s for 2 s. Its height and squash read one control; the dot swings on time alone.
// Bake either expression from its row, or every property the control drives from the control (docs/decisions/tool-panels.md#bake).
export default (
  <Composition id="jump" width={1080} height={1080} fps={30} duration={3} background="#171631">
    <Null id="height" value={160} />
    <Text
      id="J"
      text="J"
      start={0.5}
      duration={2}
      x={540}
      size={240}
      color="#f4f1ff"
      y={(t) => {
        const p = clamp(t - 0.2, 0, 1);
        return 540 - prop('height', 'value') * 4 * p * (1 - p);
      }}
      scaleY={(t) => {
        const p = clamp(t - 0.2, 0, 1);
        return 1 + (prop('height', 'value') / 1333) * 4 * p * (1 - p);
      }}
    />
    <Ellipse id="dot" w={48} h={48} x={540} fill="#99f5e1" y={(t) => (t < 1 ? 900 : 900 - 60 * sin((t - 1) * 3))} />
  </Composition>
);
