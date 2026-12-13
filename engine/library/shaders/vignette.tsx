// Vignette: the picture darkened (or tinted) toward its corners. `amount` is how much (0 none, 1 the whole colour),
// `size` where it starts from the centre (0 the centre, 1 the corners), `softness` how gradually, `color` what it
// fades to. Over a whole frame, put it on a layer as large as the frame.
//
// A shader filter: put it in a <Layer> after its <Draw> (or another effect), and point the layer's <Output> at it.
//   import Vignette from '<path to>/library/shaders/vignette.tsx';
//   <Vignette id="vignette" in={ref('draw')} … />
// Every number above may be keyframed or written as an expression, like any parameter.
export const params = {
  amount: { type: 'number', default: 0.4, min: 0, max: 1, group: 'Look' },
  size: { type: 'number', default: 0.6, min: 0, max: 1.5, group: 'Look' },
  softness: { type: 'number', default: 0.5, min: 0, max: 1, group: 'Look' },
  color: { type: 'color', default: '#000000', group: 'Look' },
};

export default () => (
  <Shader
    id="vignette"
    uAmount={amount}
    uSize={size}
    uSoftness={softness}
    uColor={color}
    frag={`uniform sampler2D uIn;
uniform float uAmount;
uniform float uSize;
uniform float uSoftness;
uniform vec3 uColor;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec4 c = texture2D(uIn, uv);
  vec2 aspect = vec2(uRes.x / uRes.y, 1.0);
  // 0 at the centre, 1 at the corners
  float r = length((uv - 0.5) * aspect) / length(0.5 * aspect);
  float s = max(uSoftness, 0.001) * 0.5;
  float v = smoothstep(uSize - s, uSize + s, r) * clamp(uAmount, 0.0, 1.0);
  gl_FragColor = vec4(mix(c.rgb, uColor * c.a, v), c.a);
}
`}
  />
);
