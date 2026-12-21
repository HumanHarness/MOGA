// Bloom: light spills from the bright parts of the picture, past its own edges. `threshold` is how bright a part must be
// to spill (0 all of it, 1 only white), `softness` how gradually it starts, `radius` how far the light reaches in px,
// `intensity` how much is added, `tint` its colour. It works in linear light, so overlapping light adds up as light does.
//
// A shader filter in steps: the bright parts at half size, blurred across and then down at a quarter, added back.
// Put it in a <Layer> after its <Draw> (or another effect), and point the layer's <Output> at it.
//   import Bloom from '<path to>/library/shaders/bloom.tsx';
//   <Bloom id="bloom" in={ref('draw')} … />
// Every number above may be keyframed or written as an expression, like any parameter.
export const params = {
  threshold: { type: 'number', default: 0.6, min: 0, max: 1, group: 'Light' },
  softness: { type: 'number', default: 0.2, min: 0, max: 1, group: 'Light' },
  radius: { type: 'number', default: 60, min: 0, max: 240, group: 'Light' },
  intensity: { type: 'number', default: 1, min: 0, max: 8, group: 'Light' },
  tint: { type: 'color', default: '#ffffff', group: 'Look' },
};

export default () => (
  <Shader
    id="bloom"
    linear
    reach={radius}
    uLight={ref('down')}
    uIntensity={intensity}
    uTint={tint}
    frag={`uniform sampler2D uIn;
uniform sampler2D uLight;
uniform float uIntensity;
uniform vec3 uTint;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec4 c = texture2D(uIn, uv);
  vec3 light = texture2D(uLight, uv).rgb * uIntensity * pow(uTint, vec3(2.2));
  // the light covers what is behind it as far as it is bright, so it shows over a transparent film too
  float cover = min(max(light.r, max(light.g, light.b)), 1.0);
  gl_FragColor = vec4(c.rgb + light, c.a + (1.0 - c.a) * cover);
}
`}
  >
    <Step
      id="bright"
      resolution={0.5}
      uThreshold={threshold}
      uSoftness={softness}
      frag={`uniform sampler2D uIn;
uniform float uThreshold;
uniform float uSoftness;
void main() {
  vec4 c = texture2D(uIn, gl_FragCoord.xy / uRes);
  // how bright it looks (0 black, 1 white), of the colour without its cover
  float most = max(c.r, max(c.g, c.b)) / max(c.a, 0.0001);
  float looks = pow(max(most, 0.0), 1.0 / 2.2);
  gl_FragColor = c * smoothstep(uThreshold - max(uSoftness, 0.001), uThreshold, looks);
}
`}
    />
    <Step
      id="across"
      resolution={0.25}
      uFrom={ref('bright')}
      uRadius={radius}
      frag={`uniform sampler2D uFrom;
uniform float uRadius;
uniform float uPx;
void main() {
  // a Gaussian that fades out at the radius, in 24 samples each way
  float reach = uRadius * uPx;
  vec4 sum = vec4(0.0);
  float all = 0.0;
  for (int i = -24; i <= 24; i++) {
    float k = float(i) / 24.0;
    float w = exp(-4.5 * k * k);
    sum += texture2D(uFrom, (gl_FragCoord.xy + vec2(k * reach, 0.0)) / uRes) * w;
    all += w;
  }
  gl_FragColor = sum / all;
}
`}
    />
    <Step
      id="down"
      resolution={0.25}
      uFrom={ref('across')}
      uRadius={radius}
      frag={`uniform sampler2D uFrom;
uniform float uRadius;
uniform float uPx;
void main() {
  float reach = uRadius * uPx;
  vec4 sum = vec4(0.0);
  float all = 0.0;
  for (int i = -24; i <= 24; i++) {
    float k = float(i) / 24.0;
    float w = exp(-4.5 * k * k);
    sum += texture2D(uFrom, (gl_FragCoord.xy + vec2(0.0, k * reach)) / uRes) * w;
    all += w;
  }
  gl_FragColor = sum / all;
}
`}
    />
  </Shader>
);
