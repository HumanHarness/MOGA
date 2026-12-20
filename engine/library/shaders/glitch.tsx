// Glitch: bands of the picture jump sideways with their colours split, changing `rate` times a second. `amount` is
// how much (0 none, 1 a lot): key it up and down for a burst. `seed` gives another pattern.
//
// A shader filter: put it in a <Layer> after its <Draw> (or another effect), and point the layer's <Output> at it.
//   import Glitch from '<path to>/library/shaders/glitch.tsx';
//   <Glitch id="glitch" in={ref('draw')} … />
// Every number above may be keyframed or written as an expression, like any parameter.
export const params = {
  amount: { type: 'number', default: 0.5, min: 0, max: 1, group: 'Look' },
  rate: { type: 'number', default: 12, min: 1, max: 60, group: 'Motion' },
  seed: { type: 'number', default: 0, group: 'Motion' },
};

export default () => (
  <Shader
    id="glitch"
    uAmount={amount}
    uRate={rate}
    uSeed={seed}
    frag={`uniform sampler2D uIn;
// hash: a whole number from whole numbers (each below 2^24), the same on every GPU. Every step is exact in 32-bit
// floats, so neither a fused multiply-add nor another order of the sums changes it; a hash like fract(p * 123.34)
// turns a last-bit difference between two GPUs' arithmetic into another value. Permutation polynomial mod 289.
float m289(float x) { return x - floor(x * 0.0034602077) * 289.0; }
float perm(float x) { x = m289(x); return m289((x * 34.0 + 10.0) * x); }
float hash(vec3 p) {
  vec3 hi = floor(p * 0.0034602077);
  vec3 lo = p - hi * 289.0;
  float h = perm(perm(perm(perm(perm(perm(lo.x) + hi.x) + lo.y) + hi.y) + lo.z) + hi.z);
  return (h + 289.0 * (step(h, -0.5) - step(288.5, h))) * 0.0034602077;
}
// floor(a / b) for b > 0, exactly: a GPU's division may land a hair under a whole quotient, and two GPUs differently
float wholeDiv(float a, float b) {
  float q = floor(a / b);
  return q + step((q + 1.0) * b, a) - (1.0 - step(q * b, a));
}
uniform float uAmount;
uniform float uRate;
uniform float uSeed;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float amount = clamp(uAmount, 0.0, 1.0);
  float f = floor(uT * max(uRate, 1.0));
  float s = floor(uSeed) * 3.0;
  float rows = 6.0 + floor(hash(vec3(f, 0.0, s)) * 24.0);
  float band = wholeDiv(gl_FragCoord.y * rows, uRes.y);
  float on = step(1.0 - amount * 0.5, hash(vec3(band, f, s + 1.0)));
  float shift = (hash(vec3(band, f, s + 2.0)) - 0.5) * 0.2 * amount * on;
  vec2 q = uv + vec2(shift, 0.0);
  vec2 d = vec2((2.0 + 10.0 * on) * amount / uRes.x, 0.0);
  vec4 r = texture2D(uIn, q + d);
  vec4 g = texture2D(uIn, q);
  vec4 b = texture2D(uIn, q - d);
  gl_FragColor = vec4(r.r, g.g, b.b, max(max(r.a, g.a), b.a));
}
`}
  />
);
