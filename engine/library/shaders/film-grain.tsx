// Film grain: fine noise over the picture, new every film frame so it boils rather than slides, strongest in the
// mid tones. `amount` is how strong (0 none), `size` the grain in pixels, `rate` new grains a second, `seed` another
// pattern of the same grain.
//
// A shader filter: put it in a <Layer> after its <Draw> (or another effect), and point the layer's <Output> at it.
//   import FilmGrain from '<path to>/library/shaders/film-grain.tsx';
//   <FilmGrain id="film" in={ref('draw')} … />
// Every number above may be keyframed or written as an expression, like any parameter.
export const params = {
  amount: { type: 'number', default: 0.15, min: 0, max: 1, group: 'Look' },
  size: { type: 'number', default: 1.5, min: 0.5, max: 8, group: 'Look' },
  rate: { type: 'number', default: 24, min: 1, max: 60, group: 'Motion' },
  seed: { type: 'number', default: 0, group: 'Motion' },
};

export default () => (
  <Shader
    id="film-grain"
    uAmount={amount}
    uSize={size}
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
// floor(a / b) for b > 0, exactly: a GPU's division may land a hair under a whole quotient, and two GPUs differently
float wholeDiv(float a, float b) {
  float q = floor(a / b);
  return q + step((q + 1.0) * b, a) - (1.0 - step(q * b, a));
}
uniform float uAmount;
uniform float uSize;
uniform float uRate;
uniform float uSeed;
void main() {
  vec4 c = texture2D(uIn, gl_FragCoord.xy / uRes);
  float f = floor(uT * max(uRate, 1.0));
  float size = max(uSize, 0.5);
  vec2 cell = vec2(wholeDiv(gl_FragCoord.x, size), wholeDiv(gl_FragCoord.y, size)) + floor(uSeed) * vec2(131.0, 71.0);
  float n = hash(vec3(cell, f)) - 0.5;
  float lum = c.a > 0.0 ? dot(c.rgb / c.a, vec3(0.2126, 0.7152, 0.0722)) : 0.0;
  float mids = 1.0 - abs(lum * 2.0 - 1.0) * 0.5;
  vec3 rgb = c.rgb + n * clamp(uAmount, 0.0, 1.0) * mids * c.a;
  gl_FragColor = vec4(clamp(rgb, 0.0, c.a), c.a);
}
`}
  />
);
