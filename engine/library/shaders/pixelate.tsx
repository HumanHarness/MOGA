// Pixelate: the picture in square blocks, each one colour. `size` is a block's side in pixels (1 the picture as it
// is); key it from large to 1 for a pixel reveal.
//
// A shader filter: put it in a <Layer> after its <Draw> (or another effect), and point the layer's <Output> at it.
//   import Pixelate from '<path to>/library/shaders/pixelate.tsx';
//   <Pixelate id="pixelate" in={ref('draw')} … />
// Every number above may be keyframed or written as an expression, like any parameter.
export const params = {
  size: { type: 'number', default: 12, min: 1, max: 400, group: 'Look' },
};

export default () => (
  <Shader
    id="pixelate"
    uSize={size}
    frag={`uniform sampler2D uIn;
uniform float uSize;
// floor(a / b) for b > 0, exactly: a GPU's division may land a hair under a whole quotient, and two GPUs differently
float wholeDiv(float a, float b) {
  float q = floor(a / b);
  return q + step((q + 1.0) * b, a) - (1.0 - step(q * b, a));
}
void main() {
  float s = max(uSize, 1.0);
  vec2 centre = (vec2(wholeDiv(gl_FragCoord.x, s), wholeDiv(gl_FragCoord.y, s)) + 0.5) * s;
  gl_FragColor = texture2D(uIn, centre / uRes);
}
`}
  />
);
