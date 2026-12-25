// <film-grain> (examples/backgrounds/components/film-grain): the grain of film over everything: two layers of noise at the grain's
// size, reseeded every film frame so it boils rather than slides, a breath of flicker and a dark vignette.
//
// One <Shader> over the 1080p box, the stage's own fragment shader (its noise, then its body) with the same uniforms;
// sizes in frame pixels are times `resolution`, as the stage's canvas pixels are. One change to its GLSL, a stopgap:
// its dark veil's alpha is raised to read as the stage's sRGB blend does (see the end of main), until the engine
// decides how it blends. `speed` is `flow` here (a group's own
// attribute is named speed).
// prettier-ignore
export const meta = {"preview":{"duration":3}};
export const params = {
  amount: { type: 'number', default: 0.4, min: 0, max: 1, group: 'Look' },
  size: { type: 'number', default: 1.6, min: 0.5, max: 6, group: 'Look' },
  rate: { type: 'number', default: 24, min: 1, max: 60, group: 'Motion' },
  vignette: { type: 'number', default: 0.35, min: 0, max: 1, group: 'Look' },
  flicker: { type: 'number', default: 0.3, min: 0, max: 1, group: 'Look' },
  fade: { type: 'number', default: 0, min: 0, group: 'Timing' },
};

export default () => (
  <Shader
    id="field"
    w={1920}
    h={1080}
    resolution={1}
    opacity={(t) => (fade > 0 ? min(clamp(t / fade, 0, 1), duration > 0 ? clamp((duration - t) / fade, 0, 1) : 1) : 1)}
    uAmount={(t) => clamp(amount, 0, 1) * 0.22}
    uSize={(t) => max(0.5, size > 0 ? size : 1.6)}
    uFrame={(t) => floor(t * max(1, rate > 0 ? rate : 24)) - floor(floor(t * max(1, rate > 0 ? rate : 24)) / 997) * 997}
    uVignette={(t) => clamp(vignette, 0, 1)}
    uFlicker={(t) => clamp(flicker, 0, 1) * 0.12}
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

uniform float uAmount;
uniform float uSize;
uniform float uFrame;
uniform float uVignette;
uniform float uFlicker;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  // grain: two layers of noise at the grain's size, reseeded every film frame, so it boils rather than slides
  vec2 g = gl_FragCoord.xy / uSize;
  vec2 seed = vec2(fract(uFrame * 0.6180339) * 311.0, fract(uFrame * 0.7548776) * 173.0);
  float n = noise(g + seed) * 0.65 + hash(floor(gl_FragCoord.xy / max(1.0, uSize * 0.5)) + seed.yx) * 0.35 - 0.5;
  // the frame's exposure breathes a little, film frame to film frame
  float flick = (hash(vec2(uFrame, 3.7)) - 0.5) * uFlicker;
  float v = n * 2.0 * uAmount + flick * 0.5;
  // light specks and dark specks, each as a veil of white or black
  vec4 col = v > 0.0 ? vec4(vec3(v), v) : vec4(0.0, 0.0, 0.0, -v);
  // the vignette: black, growing toward the corners
  vec2 c = (uv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  float vig = smoothstep(0.35, 1.05, length(c)) * uVignette;
  col = col * (1.0 - vig) + vec4(0.0, 0.0, 0.0, vig);
  // stopgap while the engine blends in linear light (the stage blends in sRGB): the black part's alpha raised so that
  // over a ground it darkens as much as the stage's does ((1 - a)^2.2, exact for black; the white specks are kept)
  float white = col.r;
  float black = max(0.0, col.a - white);
  col.a = min(1.0, white + 1.0 - pow(1.0 - black, 2.2));
  gl_FragColor = col;
}
`}
  />
);
