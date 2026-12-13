// Dissolve: the picture appears through soft noise as `progress` goes from 0 (hidden) to 1 (all shown); key it to
// reveal, or from 1 to 0 to dissolve away. `softness` is the width of the edge (0 hard), `size` the size of the
// noise's blotches in pixels, `seed` another pattern.
//
// A shader filter: put it in a <Layer> after its <Draw> (or another effect), and point the layer's <Output> at it.
//   import Dissolve from '<path to>/library/shaders/dissolve.tsx';
//   <Dissolve id="dissolve" in={ref('draw')} … />
// Every number above may be keyframed or written as an expression, like any parameter.
export const params = {
  progress: { type: 'number', default: 1, min: 0, max: 1, group: 'Motion' },
  softness: { type: 'number', default: 0.1, min: 0, max: 1, group: 'Look' },
  size: { type: 'number', default: 40, min: 1, max: 2000, group: 'Look' },
  seed: { type: 'number', default: 0, group: 'Look' },
};

export default () => (
  <Shader
    id="dissolve"
    uProgress={progress}
    uSoftness={softness}
    uSize={size}
    uSeed={seed}
    frag={`uniform sampler2D uIn;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
uniform float uProgress;
uniform float uSoftness;
uniform float uSize;
uniform float uSeed;
void main() {
  vec4 c = texture2D(uIn, gl_FragCoord.xy / uRes);
  vec2 p = gl_FragCoord.xy / max(uSize, 1.0) + vec2(uSeed * 17.31, uSeed * 7.13);
  float n = 0.0;
  float w = 0.5;
  for (int i = 0; i < 4; i++) {
    n += w * noise(p);
    p = p * 2.03 + 17.1;
    w *= 0.5;
  }
  n /= 0.9375;
  float soft = clamp(uSoftness, 0.0, 1.0);
  float edge = clamp(uProgress, 0.0, 1.0) * (1.0 + soft) - soft;
  float hidden = smoothstep(edge, edge + soft + 0.0001, n);
  gl_FragColor = c * (1.0 - hidden);
}
`}
  />
);
