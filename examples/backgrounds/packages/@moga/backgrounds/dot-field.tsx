// <dot-field> (examples/backgrounds/components/dot-field): a field of dots that swell and light up as a wave passes through them:
// rings from a point, a diagonal swell or drifting clouds, with a ring running out on each beat of `pulse`.
//
// One <Shader> over the 1080p box, the stage's own fragment shader (its noise, then its body) with the same uniforms;
// sizes in frame pixels are times `resolution`, as the stage's canvas pixels are. `speed` is `flow` here (a group's own
// attribute is named speed).
// `pulse` is a list of beats in seconds (the converter splits the stage's comma list), sorted.
// prettier-ignore
export const meta = {"preview":{"duration":5}};
export const params = {
  wave: { type: 'string', default: 'ripple', group: 'Look' },
  spacing: { type: 'number', default: 36, min: 8, max: 160, group: 'Look' },
  flow: { type: 'number', default: 1, min: 0, max: 4, group: 'Motion' },
  originX: { type: 'number', default: 0.5, min: 0, max: 1, group: 'Look' },
  originY: { type: 'number', default: 0.5, min: 0, max: 1, group: 'Look' },
  pulse: { type: 'list', default: [], group: 'Motion' },
  clear: { type: 'number', default: 0, min: 0, max: 1, group: 'Look' },
  fade: { type: 'number', default: 0, min: 0, group: 'Timing' },
};

export default () => (
  <Shader
    id="field"
    w={1920}
    h={1080}
    resolution={1}
    opacity={(t) => (fade > 0 ? min(clamp(t / fade, 0, 1), duration > 0 ? clamp((duration - t) / fade, 0, 1) : 1) : 1)}
    uCell={(t) => max(8, spacing > 0 ? spacing : 36)}
    uSpeed={(t) => max(0, flow)}
    uMode={(t) => (wave === 'diagonal' ? 1 : wave === 'clouds' ? 2 : 0)}
    uOriginX={(t) => clamp(originX, 0, 1) * 1920}
    uOriginY={(t) => (1 - clamp(originY, 0, 1)) * 1080}
    uPulse={(t) => {
      const hits = sum(pulse, (item, j) => (num(item) <= t ? 1 : 0));
      const at = sum(pulse, (item, j) => (num(item) <= t ? num(item) - (j > 0 ? num(pulse[max(0, j - 1)]) : 0) : 0));
      return hits > 0 && t - at < 2.2 ? clamp(ease('out(2)', t - at, 2.2), 0, 1) : 0;
    }}
    uClear={(t) => clamp(clear, 0, 1)}
    uQuiet="{md.sys.color.outline-variant}"
    uLit="{md.sys.color.primary}"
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

uniform float uCell;
uniform float uSpeed;
uniform float uMode;
uniform float uOriginX;
uniform float uOriginY;
uniform float uPulse;
uniform vec3 uQuiet;
uniform vec3 uLit;
uniform float uClear;
// keep the middle clear for a title: marks shrink inside a wide ellipse round the centre (clear 0: none)
float clearAt(vec2 c) {
  vec2 q = (c / uRes - 0.5) * vec2(1.0, 2.2);
  return mix(1.0, smoothstep(0.12, 0.42, length(q)), uClear);
}
float wave(vec2 c) {
  float t = uT * uSpeed;
  float v;
  if (uMode < 0.5) {
    // rings out from the origin
    float d = length(c - vec2(uOriginX, uOriginY)) / uRes.y;
    v = 0.5 + 0.5 * sin(d * 14.0 - t * 2.2);
    v *= 1.0 - smoothstep(0.2, 1.4, d) * 0.5;
  } else if (uMode < 1.5) {
    float d = dot(c / uRes.y, normalize(vec2(1.0, 0.55)));
    v = 0.5 + 0.5 * sin(d * 9.0 - t * 1.8);
  } else {
    v = smoothstep(0.35, 0.75, fbm(c / uRes.y * 2.6 + vec2(t * 0.18, -t * 0.11)));
  }
  // a pulse: one ring that runs out from the origin, fading as it goes
  float pd = length(c - vec2(uOriginX, uOriginY)) / uRes.y;
  float front = uPulse * 1.6;
  v = max(v, exp(-pow((pd - front) * 9.0, 2.0)) * (1.0 - uPulse * 0.6) * step(0.001, uPulse));
  return clamp(v, 0.0, 1.0);
}
void main() {
  vec2 cell = floor(gl_FragCoord.xy / uCell);
  vec2 c = (cell + 0.5) * uCell;
  float v = wave(c) * clearAt(c);
  float e = v * v;
  float r = uCell * mix(0.07, 0.27, e);
  float d = length(gl_FragCoord.xy - c);
  float a = 1.0 - smoothstep(r - 0.75, r + 0.75, d);
  vec3 col = mix(uQuiet, uLit, e);
  float alpha = a * mix(0.45, 1.0, e);
  gl_FragColor = vec4(col * alpha, alpha);
}
`}
  />
);
