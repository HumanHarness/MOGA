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
// hash: 0 to 1 from whole numbers (each below 2^24), the same on every GPU. Each step is exact in 32-bit floats (whole
// numbers below 2^24, kept mod the prime 4091), so neither a fused multiply-add nor another order of the sums changes
// it; a hash like fract(p * 123.34) turns a last-bit difference between two GPUs' arithmetic into another value. Each
// number is added in, then scrambled by an affine map and a cube, both one-to-one mod 4091.
float m4091(float x) { return x - floor(x * 0.00024443903) * 4091.0; }
float mixIn(float h, float v) {
  h = m4091(h + v);
  h = m4091(h * 1031.0 + 17.0);
  return m4091(m4091(h * h) * h + 911.0);
}
float hash(vec3 p) {
  vec3 hi = floor(p * 0.00024443903);
  vec3 lo = p - hi * 4091.0;
  float h = mixIn(mixIn(mixIn(mixIn(mixIn(mixIn(0.0, lo.x), hi.x), lo.y), hi.y), lo.z), hi.z);
  return (h + 4091.0 * (step(h, -0.5) - step(4090.5, h))) * 0.00024443903;
}
float noise(vec2 p, float z) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(vec3(i, z)), hash(vec3(i + vec2(1.0, 0.0), z)), u.x), mix(hash(vec3(i + vec2(0.0, 1.0), z)), hash(vec3(i + vec2(1.0, 1.0), z)), u.x), u.y);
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
    n += w * noise(p, floor(uSeed));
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
