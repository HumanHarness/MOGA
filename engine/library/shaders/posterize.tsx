// Posterize: each colour channel cut to a few levels, for flat poster colours. `levels` is how many each channel
// keeps (2 or more).
//
// A shader filter: put it in a <Layer> after its <Draw> (or another effect), and point the layer's <Output> at it.
//   import Posterize from '<path to>/library/shaders/posterize.tsx';
//   <Posterize id="posterize" in={ref('draw')} … />
// Every number above may be keyframed or written as an expression, like any parameter.
export const params = {
  levels: { type: 'number', default: 5, min: 2, max: 64, group: 'Look' },
};

export default () => (
  <Shader
    id="posterize"
    uLevels={levels}
    frag={`uniform sampler2D uIn;
uniform float uLevels;
void main() {
  vec4 c = texture2D(uIn, gl_FragCoord.xy / uRes);
  if (c.a <= 0.0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  float n = max(floor(uLevels), 2.0) - 1.0;
  vec3 s = floor(c.rgb / c.a * n + 0.5) / n;
  gl_FragColor = vec4(s * c.a, c.a);
}
`}
  />
);
