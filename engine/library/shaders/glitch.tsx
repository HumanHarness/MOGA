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
// Preserve ordinary integer seeds. For other finite floats, move the radix point in exact
// powers of two until the whole and fractional parts fit in two integer hash inputs.
// Keep the result below 98304 so even seed * 131 leaves room for pixel coordinates.
float patternSeed(float seed) {
  float v = min(abs(seed), 3.40282346e38);
  if (v < 65536.0 && v == floor(v)) return seed;
  float exponent = 0.0;
  for (int i = 0; i < 10; i++) {
    if (v >= 65536.0) {
      v *= 0.0000152587890625;
      exponent += 1.0;
    } else if (v < 1.0) {
      v *= 65536.0;
      exponent -= 1.0;
    } else break;
  }
  float h = hash(vec3(floor(v), fract(v) * 8388608.0, exponent));
  return sign(seed) * (65536.0 + floor(h * 32768.0));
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
  float s = patternSeed(uSeed) * 3.0;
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
