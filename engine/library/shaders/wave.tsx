// Wave: the picture rippled by a sine wave travelling across it, as water or heat haze. `amount` is how far it moves,
// in pixels, `wavelength` the distance between crests in pixels, `flow` crests a second, `angle` the way they travel
// (0 to the right, 90 up).
//
// A shader filter: put it in a <Layer> after its <Draw> (or another effect), and point the layer's <Output> at it.
//   import Wave from '<path to>/library/shaders/wave.tsx';
//   <Wave id="wave" in={ref('draw')} … />
// Every number above may be keyframed or written as an expression, like any parameter.
export const params = {
  amount: { type: 'number', default: 8, min: 0, max: 200, group: 'Look' },
  wavelength: {
    type: 'number',
    default: 120,
    min: 4,
    max: 4000,
    group: 'Look',
  },
  flow: { type: 'number', default: 1, group: 'Motion' },
  angle: { type: 'number', default: 90, group: 'Look' },
};

export default () => (
  <Shader
    id="wave"
    uAmount={amount}
    uWavelength={wavelength}
    uFlow={flow}
    uAngle={angle}
    frag={`uniform sampler2D uIn;
uniform float uAmount;
uniform float uWavelength;
uniform float uFlow;
uniform float uAngle;
void main() {
  float a = radians(uAngle);
  vec2 along = vec2(cos(a), sin(a));
  vec2 across = vec2(-along.y, along.x);
  float phase = 6.2831853 * (dot(gl_FragCoord.xy, along) / max(uWavelength, 1.0) - uT * uFlow);
  vec2 p = gl_FragCoord.xy + across * sin(phase) * uAmount;
  gl_FragColor = texture2D(uIn, p / uRes);
}
`}
  />
);
