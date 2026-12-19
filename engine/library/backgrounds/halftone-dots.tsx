// <halftone-dots> (examples/backgrounds/components/halftone-dots): a halftone screen on a slant: dots whose size follows a slowly moving
// tone (drifting clouds, a gradient or ripples), in one ink.
//
// One <Shader> over the 1080p box, the stage's own fragment shader (its noise, then its body) with the same uniforms;
// sizes in frame pixels are times `resolution`, as the stage's canvas pixels are. `speed` is `flow` here (a group's own
// attribute is named speed).
// `ink` is a colour; the converter turns the stage's role name into its token.
// prettier-ignore
export const meta = {"preview":{"duration":5}};
export const params = {
  field: { type: 'string', default: 'clouds', group: 'Look' },
  cell: { type: 'number', default: 22, min: 6, max: 120, group: 'Look' },
  angle: { type: 'number', default: 15, min: -90, max: 90, group: 'Look' },
  flow: { type: 'number', default: 1, min: 0, max: 4, group: 'Motion' },
  level: { type: 'number', default: 0.5, min: 0, max: 1, group: 'Look' },
  ink: { type: 'color', default: '{md.sys.color.primary}', group: 'Look' },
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
    uCell={(t) => max(6, cell > 0 ? cell : 22)}
    uAngle={(t) => (angle * PI) / 180}
    uSpeed={(t) => max(0, flow)}
    uMode={(t) => (field === 'gradient' ? 1 : field === 'ripple' ? 2 : 0)}
    uLevel={(t) => clamp(level, 0, 1)}
    uClear={(t) => clamp(clear, 0, 1)}
    uInk={ink}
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
uniform float uAngle;
uniform float uSpeed;
uniform float uMode;
uniform float uLevel;
uniform vec3 uInk;
uniform float uClear;
// keep the middle clear for a title: marks shrink inside a wide ellipse round the centre (clear 0: none)
float clearAt(vec2 c) {
  vec2 q = (c / uRes - 0.5) * vec2(1.0, 2.2);
  return mix(1.0, smoothstep(0.12, 0.42, length(q)), uClear);
}
float tone(vec2 c) {
  vec2 q = c / uRes.y;
  float t = uT * uSpeed;
  float v;
  if (uMode < 0.5) v = smoothstep(0.25, 0.78, fbm(q * 2.2 + vec2(t * 0.12, t * 0.05)));
  else if (uMode < 1.5) v = clamp(q.x / (uRes.x / uRes.y) * 0.9 + 0.25 * sin(q.y * 3.0 + t * 0.8) - 0.1 + 0.15 * sin(t * 0.4), 0.0, 1.0);
  else v = 0.5 + 0.5 * sin(length(q - vec2(0.5 * uRes.x / uRes.y, 0.5)) * 12.0 - t * 1.6);
  return clamp(v + (uLevel - 0.5) * 0.8, 0.0, 1.0);
}
void main() {
  // the screen on a slant: rotate into the grid, find this cell, rotate its centre back
  mat2 r = mat2(cos(uAngle), -sin(uAngle), sin(uAngle), cos(uAngle));
  vec2 g = r * gl_FragCoord.xy;
  vec2 cell = floor(g / uCell);
  float a = 0.0;
  // the dot of this cell and its neighbours: a big dot reaches past its own cell, as real halftone does. A dot's
  // radius is at most 0.72 of a cell, so only the three neighbours on this pixel's side of the cell can reach it
  vec2 side = step(0.5, fract(g / uCell)) * 2.0 - 1.0;
  // the tone is smooth over many cells, so one sample here serves the four dots (an fbm per dot cost 4x)
  float tv = tone(gl_FragCoord.xy);
  for (int i = 0; i <= 1; i++) {
    for (int j = 0; j <= 1; j++) {
      vec2 cc = (cell + vec2(float(i), float(j)) * side + 0.5) * uCell;
      vec2 world = cc * r;
      float v = tv * clearAt(world);
      // area follows tone: the radius grows with its square root, reaching the corners at full tone
      float rad = sqrt(v) * uCell * 0.72;
      float d = length(g - cc);
      a = max(a, 1.0 - smoothstep(rad - 0.75, rad + 0.75, d));
    }
  }
  gl_FragColor = vec4(uInk * a, a);
}
`}
  />
);
