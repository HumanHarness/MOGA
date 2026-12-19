// <light-sweep> (examples/backgrounds/components/light-sweep): beams of light falling across a lit wall, drifting slowly, with one
// bright band crossing on each beat of `sweep`.
//
// One <Shader> over the 1080p box, the stage's own fragment shader (its noise, then its body) with the same uniforms;
// sizes in frame pixels are times `resolution`, as the stage's canvas pixels are. `speed` is `flow` here (a group's own
// attribute is named speed).
// `sweep` is a list of beats in seconds (the converter splits the stage's comma list), sorted. The ground (`top` to
// `bottom`) and the light's strength follow the theme; the converter sets `theme`, `top` and `bottom`.
// prettier-ignore
export const meta = {"preview":{"duration":5}};
export const params = {
  angle: { type: 'number', default: 20, min: -80, max: 80, group: 'Look' },
  beams: { type: 'number', default: 3, min: 0, max: 6, group: 'Look' },
  flow: { type: 'number', default: 1, min: 0, max: 4, group: 'Motion' },
  glow: { type: 'number', default: 1, min: 0, max: 2, group: 'Look' },
  sweep: { type: 'list', default: [], group: 'Motion' },
  ground: { type: 'number', default: 1, min: 0, max: 1, group: 'Look' },
  theme: { type: 'string', default: 'light', group: 'Look' },
  top: { type: 'color', default: '{md.sys.color.surface-container-low}', group: 'Look' },
  bottom: { type: 'color', default: '{md.sys.color.surface-container-high}', group: 'Look' },
  fade: { type: 'number', default: 0, min: 0, group: 'Timing' },
};

export default () => (
  <Shader
    id="field"
    w={1920}
    h={1080}
    resolution={0.5}
    opacity={(t) => (fade > 0 ? min(clamp(t / fade, 0, 1), duration > 0 ? clamp((duration - t) / fade, 0, 1) : 1) : 1)}
    uTop={top}
    uBottom={bottom}
    uLight="{md.sys.color.primary}"
    uStrength={(t) => (theme === 'dark' ? 1 : 0.42)}
    uAngle={(t) => (-angle * PI) / 180}
    uBeams={(t) => max(0, min(6, floor(beams + 0.5)))}
    uSpeed={(t) => max(0, flow)}
    uGlow={(t) => clamp(glow, 0, 2)}
    uSweep={(t) => {
      const hits = sum(sweep, (item, j) => (num(item) <= t ? 1 : 0));
      const at = sum(sweep, (item, j) => (num(item) <= t ? num(item) - (j > 0 ? num(sweep[max(0, j - 1)]) : 0) : 0));
      return hits > 0 && t - at < 1.2 ? clamp(ease('inOut(2)', t - at, 1.2), 0, 1) : 0;
    }}
    uGround={(t) => (ground > 0 ? 1 : 0)}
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

uniform vec3 uTop;
uniform vec3 uBottom;
uniform vec3 uLight;
uniform float uAngle;
uniform float uBeams;
uniform float uSpeed;
uniform float uGlow;
uniform float uSweep;
uniform float uGround;
uniform float uStrength;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float aspect = uRes.x / uRes.y;
  vec2 p = vec2(uv.x * aspect, uv.y) - vec2(0.5 * aspect, 0.5);
  // across the beams (s) and along them (a): the light falls from the top, so it is strongest there
  vec2 dir = vec2(cos(uAngle), sin(uAngle));
  float s = dot(p, dir);
  float along = dot(p, vec2(-dir.y, dir.x));
  float reach = 0.55 + 0.45 * smoothstep(-0.9, 0.6, p.y);
  float t = uT * uSpeed * 0.05;
  float span = aspect * 0.5 + 0.5;
  float light = 0.0;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    if (fi >= uBeams) break;
    // each beam at its own place and width, drifting its own way and back, never leaving the frame
    float centre = sin(fi * 2.399 + t * (1.0 + 0.6 * hash(vec2(fi, 1.0)))) * span * 0.8;
    float width = 0.10 + 0.16 * hash(vec2(fi, 2.0));
    // a soft core and a wide halo, its brightness breathing slowly along its length
    float d = (s - centre) / width;
    float k = exp(-d * d) * 0.7 + exp(-d * d * 0.15) * 0.3;
    k *= 0.75 + 0.25 * noise(vec2(along * 1.5 + t * 3.0, fi * 5.0));
    light += k * (0.6 + 0.4 * hash(vec2(fi, 3.0)));
  }
  light *= uGlow * reach;
  // the sweep: one bright band crossing from one side to the other, a sharp core in a soft sheen
  float sw = mix(-span - 0.3, span + 0.3, uSweep);
  float sd = s - sw;
  float sweep = (exp(-sd * sd / 0.0012) * 0.9 + exp(-sd * sd / 0.02) * 0.45) * step(0.001, uSweep) * step(uSweep, 0.999);
  float a = clamp(light * 0.85 + sweep, 0.0, 1.0) * uStrength;
  if (uGround > 0.5) {
    vec3 ground = mix(uBottom, uTop, uv.y);
    gl_FragColor = vec4(mix(ground, uLight, a) + (hash(gl_FragCoord.xy + fract(uT) * 50.0) - 0.5) / 160.0, 1.0);
  } else {
    gl_FragColor = vec4(uLight * a, a);
  }
}
`}
  />
);
