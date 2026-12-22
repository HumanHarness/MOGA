// <mesh-gradient> (examples/backgrounds/components/mesh-gradient): a soft field of colour that flows slowly, as if lit from several sides
// at once: four pools of the scheme's colours drift on their own orbits and a gentle warp folds them together.
//
// One <Shader> over the 1080p box, the stage's own fragment shader (its noise, then its body) with the same uniforms;
// sizes in frame pixels are times `resolution`, as the stage's canvas pixels are. `speed` is `flow` here (a group's own
// attribute is named speed).
// The pools' colours (c0 to c3) come from the converter, which reads the colours named, the tone and the theme;
// vivid pools with no colours named cover more, and in the dark theme no pool is brighter than a dim glow.
// prettier-ignore
export const meta = {"preview":{"duration":6}};
export const params = {
  c0: { type: 'color', default: '{md.sys.color.primary-container}', group: 'Look' },
  c1: { type: 'color', default: '{md.sys.color.tertiary-container}', group: 'Look' },
  c2: { type: 'color', default: '{md.sys.color.secondary-container}', group: 'Look' },
  c3: { type: 'color', default: '{md.sys.color.surface-container-high}', group: 'Look' },
  colors: { type: 'string', default: '', group: 'Look' },
  tone: { type: 'string', default: 'soft', group: 'Look' },
  theme: { type: 'string', default: 'light', group: 'Look' },
  flow: { type: 'number', default: 1, min: 0, group: 'Motion' },
  warp: { type: 'number', default: 0.8, min: 0, max: 2, group: 'Motion' },
  energy: { type: 'number', default: 0, min: 0, max: 1.5, group: 'Motion' },
  fade: { type: 'number', default: 0, min: 0, group: 'Timing' },
};

export default () => (
  <Shader
    id="field"
    w={1920}
    h={1080}
    resolution={0.5}
    opacity={(t) => (fade > 0 ? min(clamp(t / fade, 0, 1), duration > 0 ? clamp((duration - t) / fade, 0, 1) : 1) : 1)}
    uBase="{md.sys.color.surface}"
    uC_0={c0}
    uC_1={c1}
    uC_2={c2}
    uC_3={c3}
    uSpeed={(t) => max(0, flow)}
    uWarp={(t) => clamp(warp, 0, 2)}
    uEnergy={(t) => clamp(energy, 0, 1)}
    uCover={(t) => (tone === 'vivid' && empty(colors) ? 1.6 : 1.1)}
    uMaxL={(t) => (theme === 'dark' ? 0.36 : 1)}
    frag={`
precision highp float;
uniform vec2 uRes;
uniform float uT;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v;
}

uniform vec3 uBase;
uniform vec3 uC[4];
uniform float uSpeed;
uniform float uWarp;
uniform float uEnergy;
uniform float uCover;
uniform float uMaxL;
void main() {
  float aspect = uRes.x / uRes.y;
  vec2 p = gl_FragCoord.xy / uRes.y;
  float t = uT * uSpeed * 0.16;
  // a slow, smooth warp: long waves that fold the pools into each other
  vec2 w = p + uWarp * 0.12 * vec2(sin(p.y * 2.3 + t * 1.3) + 0.6 * sin(p.y * 4.1 - t), cos(p.x * 1.9 - t * 1.1) + 0.6 * cos(p.x * 3.7 + t * 0.8));
  w += uWarp * 0.12 * (vec2(noise(p * 1.1 + t * 0.5), noise(p * 1.1 + 7.3 - t * 0.5)) - 0.5);
  vec3 col = vec3(0.0);
  float sum = 0.0;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    // each pool on its own orbit, at its own pace, so they pass each other
    vec2 c = vec2(0.5 * aspect, 0.5) + vec2(cos(t * (0.9 + 0.23 * fi) + fi * 1.7), sin(t * (0.7 + 0.19 * fi) + fi * 2.4)) * vec2(0.38 * aspect, 0.34);
    float d = length(w - c);
    float k = exp(-d * d * mix(4.5, 3.6, uEnergy));
    col += uC[i] * k;
    sum += k;
  }
  col = mix(uBase, col / max(sum, 1e-4), clamp(sum * uCover * mix(1.0, 1.2, uEnergy), 0.0, 1.0));
  // energy lifts it: richer colour, a touch brighter
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = clamp(mix(vec3(l), col, 1.0 + 0.45 * uEnergy) * (1.0 + 0.05 * uEnergy), 0.0, 1.0);
  // in dark, no pool brighter than a dim glow, so light text over it always reads
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float cap = min(1.0, uMaxL / max(lum, 1e-4));
  col *= cap;
  // dimmed colour turns grey: give back the richness it lost
  float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = clamp(mix(vec3(l2), col, 1.0 + 0.6 * (1.0 - cap)), 0.0, 1.0);
  // a fine dither, so the long gradients never band in an 8-bit video
  col += (hash(gl_FragCoord.xy + fract(uT * 7.0) * 91.0) - 0.5) / 128.0;
  gl_FragColor = vec4(col, 1.0);
}
`}
  />
);
