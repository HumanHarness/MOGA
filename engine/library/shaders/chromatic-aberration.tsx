// Chromatic aberration: the picture's red, green and blue drawn apart along one direction, as a cheap lens or a
// glitch splits them. `amount` is how far red and blue each move from green, in pixels; `angle` the direction (0 to
// the right, 90 up).
//
// A shader filter: put it in a <Layer> after its <Draw> (or another effect), and point the layer's <Output> at it.
//   import ChromaticAberration from '<path to>/library/shaders/chromatic-aberration.tsx';
//   <ChromaticAberration id="chromatic" in={ref('draw')} … />
// Every number above may be keyframed or written as an expression, like any parameter.
export const params = {
  amount: { type: 'number', default: 4, min: 0, max: 200, group: 'Look' },
  angle: { type: 'number', default: 0, group: 'Look' },
};

export default () => (
  <Shader
    id="chromatic-aberration"
    uAmount={amount}
    uAngle={angle}
    frag={`uniform sampler2D uIn;
uniform float uAmount;
uniform float uAngle;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float a = radians(uAngle);
  vec2 d = vec2(cos(a), sin(a)) * max(uAmount, 0.0) / uRes;
  vec4 r = texture2D(uIn, uv + d);
  vec4 g = texture2D(uIn, uv);
  vec4 b = texture2D(uIn, uv - d);
  gl_FragColor = vec4(r.r, g.g, b.b, max(max(r.a, g.a), b.a));
}
`}
  />
);
