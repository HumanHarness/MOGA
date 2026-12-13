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
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
uniform float uAmount;
uniform float uRate;
uniform float uSeed;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float amount = clamp(uAmount, 0.0, 1.0);
  float f = mod(floor(uT * max(uRate, 1.0)), 997.0);
  float rows = 6.0 + floor(hash(vec2(f, uSeed + 1.0)) * 24.0);
  float band = floor(uv.y * rows);
  float on = step(1.0 - amount * 0.5, hash(vec2(band, f + uSeed * 13.0)));
  float shift = (hash(vec2(band * 1.7, f * 3.1 + uSeed)) - 0.5) * 0.2 * amount * on;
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
