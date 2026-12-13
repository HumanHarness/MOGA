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
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
uniform float uAmount;
uniform float uSize;
uniform float uRate;
uniform float uSeed;
void main() {
  vec4 c = texture2D(uIn, gl_FragCoord.xy / uRes);
  float f = mod(floor(uT * max(uRate, 1.0)), 997.0);
  vec2 cell = floor(gl_FragCoord.xy / max(uSize, 0.5));
  float n = hash(cell + vec2(fract(f * 0.6180339) * 311.0 + uSeed * 31.7, fract(f * 0.7548776) * 173.0 + uSeed * 11.3)) - 0.5;
  float lum = c.a > 0.0 ? dot(c.rgb / c.a, vec3(0.2126, 0.7152, 0.0722)) : 0.0;
  float mids = 1.0 - abs(lum * 2.0 - 1.0) * 0.5;
  vec3 rgb = c.rgb + n * clamp(uAmount, 0.0, 1.0) * mids * c.a;
  gl_FragColor = vec4(clamp(rgb, 0.0, c.a), c.a);
}
`}
  />
);
